//! A single private CPU inference pipe. Only the engine protocol can reach it.
//! One active detector, no frame backlog. The worker gets no credentials or paths
//! from a web page. Closing a session interrupts blocked I/O on the worker.
use crate::wire::{Answer, Fault};
use serde_json::Value;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex, MutexGuard};
use std::time::{Duration, Instant};

const FRAME: usize = 320 * 180 * 4;
const LIMIT: usize = 65536;
const PROGRAM: &str = include_str!("vision_cpu.py");
// Leave margin inside the host's 4.5 s watchdog. Loading the model is only
// part of the first frame; a stalled warm inference should fail sooner.
const FIRST_FRAME: Duration = Duration::from_millis(3500);
const NEXT_FRAME: Duration = Duration::from_millis(750);
static SLOT: Mutex<Slot> = Mutex::new(Slot { owner: None, pipe: None });

struct Slot {
    owner: Option<String>,
    pipe: Option<Arc<Pipe>>,
}
impl Slot {
    fn stop(&mut self) {
        self.owner = None;
        if let Some(pipe) = self.pipe.take() {
            pipe.cancel();
        }
    }
}
pub fn close() {
    if let Ok(mut slot) = SLOT.lock() { slot.stop(); }
}

// One live I/O thread and at most one retiring thread. A blocked OS spawn
// or an inherited pipe cannot tie up the host's thread pool across retries.
static THREADS: AtomicUsize = AtomicUsize::new(0);
struct Permit;
impl Drop for Permit {
    fn drop(&mut self) { THREADS.fetch_sub(1, Ordering::AcqRel); }
}

enum Phase { Idle, Requested, Working, Answer(Value), Closed }
struct State {
    phase: Phase,
    frame: Vec<u8>,
    child: Option<Child>,
    warm: bool,
}

// The pipe itself identifies a session, even if an old ID is reused. Only
// the I/O thread touches stdio. It releases locks for child launch, I/O and wait.
struct Pipe {
    state: Mutex<State>,
    changed: Condvar,
}
impl Pipe {
    fn start(make: impl FnOnce() -> Result<Child, Fault> + Send + 'static) -> Result<Arc<Self>, Fault> {
        THREADS.fetch_update(Ordering::AcqRel, Ordering::Acquire, |n| (n < 2).then_some(n + 1))
            .map_err(|_| busy())?;
        let permit = Permit;
        let pipe = Arc::new(Self {
            state: Mutex::new(State {
                phase: Phase::Idle, frame: Vec::with_capacity(FRAME), child: None, warm: false,
            }),
            changed: Condvar::new(),
        });
        let io = Arc::clone(&pipe);
        std::thread::Builder::new().name("vision-io".into()).spawn(move || {
            let _permit = permit;
            io.serve(make);
        }).map_err(|_| unavailable())?;
        Ok(pipe)
    }

    fn state(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn cancel(&self) { self.cancel_locked(&mut self.state()); }

    fn cancel_locked(&self, s: &mut State) {
        if matches!(s.phase, Phase::Closed) { return; }
        s.phase = Phase::Closed;
        s.frame.fill(0);
        s.frame.clear();
        self.changed.notify_all();
        if let Some(child) = s.child.as_mut() { let _ = child.kill(); }
    }

    fn request(&self, body: &[u8], start: Instant) -> Answer {
        let mut s = self.state();
        match s.phase {
            Phase::Idle => (),
            Phase::Closed => return Err(unavailable()),
            _ => return Err(busy()),
        }
        let limit = if s.warm { NEXT_FRAME } else { FIRST_FRAME };
        s.frame.extend_from_slice(body);
        s.phase = Phase::Requested;
        self.changed.notify_one();
        let (mut s, waited) = self.changed.wait_timeout_while(s, limit.saturating_sub(start.elapsed()),
            |s| matches!(s.phase, Phase::Requested | Phase::Working))
            .unwrap_or_else(|e| e.into_inner());
        if matches!(s.phase, Phase::Closed) { return Err(unavailable()); }
        if waited.timed_out() || start.elapsed() >= limit {
            self.cancel_locked(&mut s);
            return Err(Fault::new("ETIMEDOUT", "Offline detector timed out"));
        }
        match std::mem::replace(&mut s.phase, Phase::Idle) {
            Phase::Answer(boxes) => { s.warm = true; Ok((boxes, vec![])) }
            _ => Err(unavailable()),
        }
    }

    fn serve(&self, make: impl FnOnce() -> Result<Child, Fault>) {
        if matches!(self.state().phase, Phase::Closed) { return; }
        let Ok(mut child) = make() else { self.cancel(); return; };
        let (Some(mut input), Some(mut output)) = (child.stdin.take(), child.stdout.take()) else {
            self.cancel();
            return reap(child);
        };
        let mut s = self.state();
        if matches!(s.phase, Phase::Closed) {
            drop(s);
            return reap(child);
        }
        s.child = Some(child);
        loop {
            s = self.changed.wait_while(s, |s| !matches!(s.phase, Phase::Requested | Phase::Closed))
                .unwrap_or_else(|e| e.into_inner());
            if matches!(s.phase, Phase::Closed) { break; }
            s.phase = Phase::Working;
            let mut frame = std::mem::take(&mut s.frame);
            drop(s);
            let result = exchange(&mut input, &mut output, &mut frame);
            frame.clear();
            s = self.state();
            if matches!(s.phase, Phase::Closed) { break; }
            s.frame = frame;
            let Ok(boxes) = result else { break; };
            s.phase = Phase::Answer(boxes);
            self.changed.notify_all();
        }
        let child = s.child.take();
        self.cancel_locked(&mut s);
        drop(s);
        drop(input);
        drop(output);
        if let Some(child) = child { reap(child); }
    }
}

fn reap(mut child: Child) {
    let _ = child.kill();
    let _ = child.wait();
}

fn busy() -> Fault { Fault::new("EBUSY", "Detector busy") }
fn unavailable() -> Fault { Fault::new("ENODEV", "Offline detector unavailable") }
fn worker() -> Result<Child, Fault> {
    let place = super::place();
    let model = place.root.join("app/lib/vision-model/nanodet.onnx");
    if !model.is_file() { return Err(unavailable()); }
    // Both paths are owned by the host. A page may only supply the frame bytes.
    let binary = place.root.join("glint-vision/bin").join(
        if cfg!(windows) { "glint-vision.exe" } else { "glint-vision" });
    let mut cmd = if place.resources.join("app/engine.js").is_file() && binary.is_file() {
        Command::new(binary)
    } else {
        // Development fallback for a source checkout without the native helper.
        let python = std::env::var_os("GLINT_VISION_PYTHON").map(PathBuf::from)
            .filter(|p| p.is_absolute() && p.is_file()).ok_or_else(unavailable)?;
        if !matches!(python.file_name().and_then(|s| s.to_str()),
            Some("python" | "python3" | "python3.13" | "python.exe" | "python3.exe")) {
            return Err(unavailable());
        }
        let mut fallback = Command::new(python);
        fallback.args(["-I","-B","-u","-c",PROGRAM]);
        fallback
    };
    cmd.env_clear().current_dir(model.parent().unwrap_or(Path::new(".")));
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        if let Some(root) = std::env::var_os("SystemRoot") { cmd.env("SystemRoot", root); }
        cmd.creation_flags(0x08000000);
    }
    cmd.arg(model)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .spawn().map_err(|_| unavailable())
}

fn exchange(input: &mut impl Write, output: &mut impl Read, frame: &mut [u8]) -> io::Result<Value> {
    if frame.len() != FRAME { return Err(io::ErrorKind::InvalidInput.into()); }
    let written = input.write_all(frame);
    // Don't retain the Rust copy of the pixels while waiting for inference.
    frame.fill(0);
    written?;
    input.flush()?;
    let mut header = [0u8; 4];
    output.read_exact(&mut header)?;
    let n = u32::from_le_bytes(header) as usize;
    if !(2..=LIMIT).contains(&n) { return Err(io::ErrorKind::InvalidData.into()); }
    let mut payload = vec![0; n];
    output.read_exact(&mut payload)?;
    let boxes: Value = serde_json::from_slice(&payload)?;
    if !boxes.as_array().is_some_and(|v| v.len() <= 24) {
        return Err(io::ErrorKind::InvalidData.into());
    }
    Ok(boxes)
}

pub fn call(op: &str, a: &Value, body: &[u8]) -> Answer {
    let start = Instant::now();
    let id = a.get("id").and_then(Value::as_str)
        .filter(|s| s.len()==32 && s.bytes().all(|c| c.is_ascii_hexdigit()))
        .ok_or_else(unavailable)?;
    let mut slot = SLOT.lock().map_err(|_| unavailable())?;
    if op == "begin" && body.is_empty() {
        slot.stop();
        slot.owner = Some(id.to_owned());
        return Ok((Value::Bool(true),vec![]));
    }
    if slot.owner.as_deref()!=Some(id) { return Err(unavailable()); }
    if op == "stop" && body.is_empty() {
        slot.stop();
        return Ok((Value::Bool(true),vec![]));
    }
    if op!="detect" || body.len()!=FRAME { return Err(unavailable()); }
    if slot.pipe.is_none() { slot.pipe = Some(Pipe::start(worker)?); }
    let pipe = Arc::clone(slot.pipe.as_ref().ok_or_else(unavailable)?);
    drop(slot);
    pipe.request(body, start)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_fixed_size_channel() {
        let mut frame=vec![7;FRAME];
        let mut sent=vec![];
        let ok=exchange(&mut sent,&mut &b"\x02\0\0\0[]"[..],&mut frame).unwrap();
        assert!(ok.as_array().unwrap().is_empty());
        assert_eq!(sent.len(),FRAME);
        assert!(sent.iter().all(|&b| b == 7));
        assert!(frame.iter().all(|&b| b == 0));
        frame.fill(9);
        let mut full = &mut [0u8; 0][..];
        assert!(exchange(&mut full, &mut &[][..], &mut frame).is_err());
        assert!(frame.iter().all(|&b| b == 0));
        assert!(exchange(&mut sent,&mut &[][..],&mut frame[1..]).is_err());
        for packet in [&b"\x02\0\0\0["[..],b"\xff\xff\xff\xff",b"\x02\0\0\0{}"] {
            assert!(exchange(&mut sent,&mut &packet[..],&mut frame).is_err());
        }
    }
    #[test]
    fn stop_revokes_only_its_own_session() {
        let a=serde_json::json!({"id":"a".repeat(32)});
        let b=serde_json::json!({"id":"b".repeat(32)});
        assert!(call("begin",&a,&[]).is_ok());
        assert!(call("begin",&b,&[]).is_ok());
        assert!(call("stop",&a,&[]).is_err());
        assert!(call("detect",&b,&[0;2]).is_err());
        assert!(call("stop",&b,&[]).is_ok());
        assert!(call("detect",&b,&[0;FRAME]).is_err());
    }

    #[test]
    fn stalled_startup_can_be_stopped_and_replaced_without_a_backlog() {
        use std::sync::mpsc::channel;
        let (entered, ready) = channel();
        let (release, gate) = channel();
        let first = Pipe::start(move || {
            entered.send(()).unwrap();
            let _ = gate.recv_timeout(Duration::from_secs(5));
            Err(unavailable())
        }).unwrap();
        ready.recv_timeout(Duration::from_secs(2)).unwrap();
        let pending = Arc::clone(&first);
        let waiter = std::thread::spawn(move || {
            pending.request(&vec![1; FRAME], Instant::now())
        });
        let (s, _) = first.changed.wait_timeout_while(first.state(), Duration::from_secs(2),
            |s| matches!(s.phase, Phase::Idle)).unwrap();
        assert!(matches!(s.phase, Phase::Requested));
        drop(s);
        let frame = vec![2; FRAME];
        assert_eq!(first.request(&frame, Instant::now()).unwrap_err().code, "EBUSY");
        first.cancel();
        assert_eq!(waiter.join().unwrap().unwrap_err().code, "ENODEV");
        assert!(first.state().frame.is_empty());

        // Simulate an exhausted first-frame budget without sleeping 3.5 s.
        let (resume, blocked) = channel();
        let next = Pipe::start(move || {
            let _ = blocked.recv_timeout(Duration::from_secs(5));
            Err(unavailable())
        }).unwrap();
        assert!(matches!(Pipe::start(|| Err(unavailable())), Err(f) if f.code == "EBUSY"));
        let start = Instant::now() - FIRST_FRAME;
        assert_eq!(next.request(&frame, start).unwrap_err().code, "ETIMEDOUT");
        assert!(next.state().frame.is_empty());
        assert_eq!(next.request(&frame, Instant::now()).unwrap_err().code, "ENODEV");
        let _ = resume.send(());
        let _ = release.send(());
    }
}
