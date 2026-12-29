// Fixed CPU-only NanoDet worker. Only the trusted host supplies the model path.
// No capture, browser, network provider, model plugins, prompts or output files.
#ifdef _WIN32
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <bcrypt.h>
#include <fcntl.h>
#include <io.h>
#elif defined(__APPLE__)
#define __STDC_WANT_LIB_EXT1__ 1
#include <CommonCrypto/CommonDigest.h>
#else
#include <openssl/sha.h>
#endif

#include <onnxruntime_c_api.h>
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <memory>
#include <string>
#include <vector>

namespace {
constexpr int W = 320, H = 180, Side = 416, Top = 91, Area = Side * Side;
constexpr int Cells[] = {2704, 676, 169};
constexpr size_t MaxBoxes = 24;
constexpr size_t ModelBytes = 3800954;
constexpr char ModelSHA[] = "4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186";
constexpr double Mean[] = {103.53, 116.28, 123.675};
constexpr double Scale[] = {57.375, 57.12, 58.395};
using Pixels = std::array<uint8_t, W * H * 4>;
using Floats = std::vector<float>;
using Outputs = std::array<Floats, 6>;

struct Failure {};
void check(bool valid) {
    if (!valid) throw Failure{};
}

void wipe(void* data, size_t n) {
#ifdef _WIN32
    SecureZeroMemory(data, n);
#elif defined(__APPLE__)
    memset_s(data, n, 0, n);
#else
    explicit_bzero(data, n);
#endif
}

std::vector<uint8_t> read_model(const std::filesystem::path& path) {
    check(std::filesystem::is_regular_file(std::filesystem::symlink_status(path)));
    check(std::filesystem::file_size(path) == ModelBytes);
    std::ifstream file(path, std::ios::binary);
    std::vector<uint8_t> bytes(ModelBytes);
    file.read(reinterpret_cast<char*>(bytes.data()), ModelBytes);
    check(file.good() && file.peek() == std::char_traits<char>::eof() && !file.bad());
    uint8_t digest[32]{};
#ifdef _WIN32
    BCRYPT_ALG_HANDLE alg = nullptr;
    check(BCryptOpenAlgorithmProvider(&alg, BCRYPT_SHA256_ALGORITHM, nullptr, 0) >= 0);
    const auto status = BCryptHash(alg, nullptr, 0, bytes.data(), static_cast<ULONG>(bytes.size()),
                                   digest, sizeof(digest));
    BCryptCloseAlgorithmProvider(alg, 0);
    check(status >= 0);
#elif defined(__APPLE__)
    check(CC_SHA256(bytes.data(), static_cast<CC_LONG>(bytes.size()), digest) != nullptr);
#else
    check(SHA256(bytes.data(), bytes.size(), digest) != nullptr);
#endif
    constexpr char hex[] = "0123456789abcdef";
    for (size_t i = 0; i < sizeof(digest); ++i) {
        check(ModelSHA[2*i] == hex[digest[i] >> 4] && ModelSHA[2*i+1] == hex[digest[i] & 15]);
    }
    return bytes;
}

struct Axis {
    int a, b;
    double weight;
};
template<size_t N> std::array<Axis, N> axis(int limit) {
    std::array<Axis, N> map;
    for (size_t i = 0; i < N; ++i) {
        double p = std::max(0., (i + .5) / 1.3 - .5);
        int a = static_cast<int>(p);
        map[i] = {a, std::min(limit-1, a+1), p-a};
    }
    return map;
}

// Same half-pixel origin, RGB order and double-precision interpolation as vision_cpu.py.
void normalize(const Pixels& pixels, float* tensor) {
    static const auto xs = axis<Side>(W);
    static const auto ys = axis<Side - 2*Top>(H);
    for (int c = 0; c < 3; ++c) {
        auto plane = tensor + c * Area;
        const float black = static_cast<float>(-Mean[c]/Scale[c]);
        std::fill_n(plane, Top * Side, black);
        std::fill_n(plane + (Side-Top)*Side, Top * Side, black);
    }
    for (size_t y = 0; y < ys.size(); ++y) {
        const auto v = ys[y];
        const auto a = pixels.data() + v.a * W*4;
        const auto b = pixels.data() + v.b * W*4;
        auto out = tensor + (y+Top)*Side;
        for (size_t x = 0; x < xs.size(); ++x) {
            const auto u = xs[x];
            for (int c = 0; c < 3; ++c) {
                int i = u.a*4+c, j = u.b*4+c;
                double p = a[i]*(1-u.weight) + a[j]*u.weight;
                double q = b[i]*(1-u.weight) + b[j]*u.weight;
                out[c*Area+x] = static_cast<float>((p*(1-v.weight)+q*v.weight-Mean[c])/Scale[c]);
            }
        }
    }
}

struct Box {
    int label;
    double score, x, y, right, bottom;
};

double distance(const float* raw, int stride) {
    double peak = *std::max_element(raw, raw+8);
    double sum = 0, total = 0;
    for (int i = 0; i < 8; ++i) {
        double k = std::exp(raw[i]-peak);
        sum += k;
        total += k*i;
    }
    check(sum > 0 && std::isfinite(sum));
    return total/sum*stride;
}

bool overlaps(const Box& a, const Box& b) {
    if (a.label != b.label) return false;
    double w = std::max(0., std::min(a.right,b.right)-std::max(a.x,b.x));
    double h = std::max(0., std::min(a.bottom,b.bottom)-std::max(a.y,b.y));
    return w*h > .5*((a.right-a.x)*(a.bottom-a.y)+(b.right-b.x)*(b.bottom-b.y)-w*h);
}

std::string decode(const Outputs& out) {
    std::vector<Box> proposals;
    for (int band = 0; band < 3; ++band) {
        const int stride = 8 << band, grid = Side/stride;
        for (int i = 0; i < Cells[band]; ++i) {
            auto values = out[band].data()+i*80;
            float best = 0;
            for (int j = 0; j < 80; ++j) best = std::max(best, values[j]);
            if (!(best > .35f && best <= 1.f)) continue;
            int label = static_cast<int>(std::find(values, values+80, best)-values);
            const auto raw = out[band+3].data()+i*32;
            double cx = (i%grid+.5)*stride-.5, cy = (i/grid+.5)*stride-.5-Top;
            double x = std::max(0., (cx-distance(raw, stride))/1.3);
            double y = std::max(0., (cy-distance(raw+8, stride))/1.3);
            double r = std::min(320., (cx+distance(raw+16, stride))/1.3);
            double b = std::min(180., (cy+distance(raw+24, stride))/1.3);
            if (r-x > 1 && b-y > 1) proposals.push_back({label, best, x, y, r, b});
        }
    }
    std::stable_sort(proposals.begin(), proposals.end(), [](const Box& a, const Box& b) {
        return a.score > b.score;
    });
    std::array<Box, MaxBoxes> keep{};
    size_t n = 0;
    std::string json = "[";
    for (const Box& box : proposals) {
        if (std::any_of(keep.begin(), keep.begin()+n, [&](const Box& b){ return overlaps(box, b); })) continue;
        if (n) json += ',';
        keep[n++] = box;
        auto rounded = [](double x){ return static_cast<int>(x+.5); };
        const int milli = rounded(box.score*1000);
        char row[100];
        int len = std::snprintf(row, sizeof(row), "[%d,%d.%03d,%d,%d,%d,%d]",
            box.label, milli/1000, milli%1000, rounded(box.x), rounded(box.y),
            rounded(box.right-box.x), rounded(box.bottom-box.y));
        check(len > 0 && static_cast<size_t>(len) < sizeof(row));
        json.append(row, static_cast<size_t>(len));
        if (n == MaxBoxes) break;
    }
    json += ']';
    return json;
}

void ORT_API_CALL discard_log(void*, OrtLoggingLevel, const char*, const char*, const char*, const char*) {}

class Detector {
    const OrtApi* api;
    OrtEnv* env = nullptr;
    OrtSessionOptions* options = nullptr;
    OrtSession* session = nullptr;
    OrtMemoryInfo* memory = nullptr;
    OrtAllocator* allocator = nullptr;
    OrtValue* input = nullptr;
    std::array<OrtValue*, 6> results{};
    std::string input_name;
    std::array<std::string, 6> names;
    Floats tensor;
    Outputs outputs;
    Pixels pixels{};

    void ok(OrtStatus* status) {
        if (status) {
            api->ReleaseStatus(status);
            throw Failure{};
        }
    }

    template<size_t N> void bind(bool in, size_t i, const std::array<int64_t, N>& shape,
                                  std::string& name, Floats& values, OrtValue** value) {
        OrtTypeInfo* info = nullptr;
        ok(in ? api->SessionGetInputTypeInfo(session, i, &info)
              : api->SessionGetOutputTypeInfo(session, i, &info));
        std::unique_ptr<OrtTypeInfo, decltype(api->ReleaseTypeInfo)> free_info(info, api->ReleaseTypeInfo);
        const OrtTensorTypeAndShapeInfo* spec = nullptr;
        ok(api->CastTypeInfoToTensorInfo(info, &spec));
        check(spec != nullptr);
        ONNXTensorElementDataType type;
        ok(api->GetTensorElementType(spec, &type));
        size_t rank = 0;
        ok(api->GetDimensionsCount(spec, &rank));
        check(type == ONNX_TENSOR_ELEMENT_DATA_TYPE_FLOAT && rank == N);
        std::array<int64_t, N> actual{};
        ok(api->GetDimensions(spec, actual.data(), N));
        check(shape == actual);
        char* key = nullptr;
        ok(in ? api->SessionGetInputName(session, i, allocator, &key)
              : api->SessionGetOutputName(session, i, allocator, &key));
        check(key != nullptr);
        name = key;
        allocator->Free(allocator, key);
        check(!name.empty());
        size_t count = 1;
        for (auto dim : shape) count *= static_cast<size_t>(dim);
        values.resize(count);
        ok(api->CreateTensorWithDataAsOrtValue(memory, values.data(), count*sizeof(float),
                                               shape.data(), N, type, value));
    }

    void clear() {
        wipe(pixels.data(), pixels.size());
        if (!tensor.empty()) wipe(tensor.data(), tensor.size()*sizeof(float));
        for (auto& v : outputs) if (!v.empty()) wipe(v.data(), v.size()*sizeof(float));
    }

public:
    explicit Detector(const OrtApi* ort) : api(ort) {}
    Detector(const Detector&) = delete;
    Detector& operator=(const Detector&) = delete;
    ~Detector() {
        clear();
        for (auto value : results) if (value) api->ReleaseValue(value);
        if (input) api->ReleaseValue(input);
        if (session) api->ReleaseSession(session);
        if (memory) api->ReleaseMemoryInfo(memory);
        if (options) api->ReleaseSessionOptions(options);
        if (env) api->ReleaseEnv(env);
    }

    void open(const std::vector<uint8_t>& model) {
        ok(api->CreateEnvWithCustomLogger(discard_log, nullptr, ORT_LOGGING_LEVEL_ERROR, "glint", &env));
        ok(api->DisableTelemetryEvents(env));
        ok(api->CreateSessionOptions(&options));
        ok(api->SetSessionExecutionMode(options, ORT_SEQUENTIAL));
        ok(api->SetIntraOpNumThreads(options, 2));
        // Reduce stragglers on mixed CPU cores and release the pool between frames.
        ok(api->AddSessionConfigEntry(options, "session.dynamic_block_base", "4"));
        ok(api->AddSessionConfigEntry(options, "session.force_spinning_stop", "1"));
        ok(api->SetInterOpNumThreads(options, 1));
        ok(api->SetSessionGraphOptimizationLevel(options, ORT_ENABLE_ALL));
        // ORT uses its built-in CPU EP when no other provider is registered.
        ok(api->CreateSessionFromArray(env, model.data(), model.size(), options, &session));
        size_t inputs = 0, count = 0;
        ok(api->SessionGetInputCount(session, &inputs));
        ok(api->SessionGetOutputCount(session, &count));
        check(inputs == 1 && count == results.size());
        ok(api->GetAllocatorWithDefaultOptions(&allocator));
        ok(api->CreateCpuMemoryInfo(OrtArenaAllocator, OrtMemTypeDefault, &memory));
        bind<4>(true, 0, {1, 3, Side, Side}, input_name, tensor, &input);
        for (size_t i = 0; i < count; ++i) {
            bind<3>(false, i, {1, Cells[i%3], i < 3 ? 80 : 32}, names[i], outputs[i], &results[i]);
        }
    }

    void serve() {
        const char* key = input_name.c_str();
        const OrtValue* value = input;
        std::array<const char*, 6> keys{};
        for (size_t i = 0; i < keys.size(); ++i) keys[i] = names[i].c_str();
        for (;;) {
            size_t received = 0;
            while (received < pixels.size()) {
                auto n = std::fread(pixels.data()+received, 1, pixels.size()-received, stdin);
                if (!n) {
                    check(!received && std::feof(stdin) && !std::ferror(stdin));
                    return;
                }
                received += n;
            }
            normalize(pixels, tensor.data());
            ok(api->Run(session, nullptr, &key, &value, 1, keys.data(), keys.size(), results.data()));
            std::string json = decode(outputs);
            clear();
            check(json.size() >= 2 && json.size() <= 65536);
            auto count = static_cast<uint32_t>(json.size());
            uint8_t prefix[4]{};
            for (int i = 0; i < 4; ++i) prefix[i] = static_cast<uint8_t>(count >> (8*i));
            check(std::fwrite(prefix, 1, 4, stdout) == 4);
            check(std::fwrite(json.data(), 1, json.size(), stdout) == json.size());
            check(std::fflush(stdout) == 0);
        }
    }
};
} // namespace

#ifdef _WIN32
int wmain(int argc, wchar_t** argv) {
#else
int main(int argc, char** argv) {
#endif
    try {
        check(argc == 2);
#ifdef _WIN32
        check(_setmode(_fileno(stdin), _O_BINARY) != -1);
        check(_setmode(_fileno(stdout), _O_BINARY) != -1);
#endif
        check(std::setvbuf(stdin, nullptr, _IONBF, 0) == 0);
        auto model = read_model(argv[1]);
        auto base = OrtGetApiBase();
        check(base && std::strcmp(base->GetVersionString(), GLINT_ORT_VERSION) == 0);
        auto ort = base->GetApi(ORT_API_VERSION);
        check(ort != nullptr);
        auto detector = std::make_unique<Detector>(ort);
        detector->open(model);
        detector->serve();
        return 0;
    } catch (...) {
        // Never log frames, paths, errors from the runtime or partial replies.
        return 1;
    }
}
