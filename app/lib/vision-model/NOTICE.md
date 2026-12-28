# Local object detection

The included nanodet.onnx is the unmodified OpenCV Zoo NanoDet-Plus m 1.5x 416 model, object_detection_nanodet_2022nov.onnx. Source [OpenCV Zoo](https://github.com/opencv/opencv_zoo/tree/main/models/object_detection_nanodet) and [NanoDet](https://github.com/RangiLyu/nanodet). The OpenCV Zoo model directory identifies its files as Apache-2.0. See LICENSE. Model SHA-256 is 4b82da9944b88577175ee23a459dce2e26e6e4be573def65b1055dc2d9720186.

The development installer includes onnxruntime-node 1.22.0 and onnxruntime-common 1.22.0 from Microsoft. The adjacent onnxruntime-LICENSE and onnxruntime-ThirdPartyNotices.txt files contain upstream notices. Source [ONNX Runtime v1.22.0](https://github.com/microsoft/onnxruntime/tree/v1.22.0). The desktop vision process uses the CPU execution provider. The speech worker uses its own separate runtime.
