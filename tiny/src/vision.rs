//! A single private CPU inference pipe. Only the engine protocol can reach it.
//! One active detector, no frame backlog. The worker gets no credentials or paths
//! from a web page. Closing a session interrupts blocked I/O on the worker.
use crate::wire::{Answer, Fault};
use serde_json::Value;
use std::io::{self, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;

const FRAME: usize = 320 * 180 * 4;
const LIMIT: usize = 65536;
const PROGRAM: &str = include_str!("vision_cpu.py");
static SLOT: Mutex<Slot> = Mutex::new(Slot { owner: None, child: None });

struct Slot {
    owner: Option<String>,
    child: Option<Child>,
}
impl Slot {
    fn stop(&mut self) {
        self.owner = None;
        if let Some(mut child) = self.child.take() {
            let _ = child.kill();
            // The worker may have a read pending. Never wait on the UI thread.
            std::thread::spawn(move || { let _ = child.wait(); });
        }
    }
}
pub fn close() {
    if let Ok(mut slot) = SLOT.lock() { slot.stop(); }
}

fn unavailable() -> Fault { Fault::new("ENODEV", "Offline detector unavailable") }
fn worker() -> Result<Child, Fault> {
    // Explicit local opt-in. Do not search PATH or launch a renderer-supplied executable.
    let python = std::env::var_os("GLINT_VISION_PYTHON").map(PathBuf::from)
        .filter(|p| p.is_absolute() && p.is_file()).ok_or_else(unavailable)?;
    if !matches!(python.file_name().and_then(|s| s.to_str()),
        Some("python" | "python3" | "python3.13" | "python.exe" | "python3.exe")) {
        return Err(unavailable());
    }
    let model = super::place().root.join("app/lib/vision-model/nanodet.onnx");
    if !model.is_file() { return Err(unavailable()); }
    let mut cmd = Command::new(&python);
    cmd.env_clear().current_dir(model.parent().unwrap_or(Path::new(".")));
    #[cfg(windows)] {
        use std::os::windows::process::CommandExt;
        if let Some(root) = std::env::var_os("SystemRoot") { cmd.env("SystemRoot", root); }
        cmd.creation_flags(0x08000000);
    }
    cmd.args(["-I","-B","-u","-c",PROGRAM]).arg(model)
        .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null())
        .spawn().map_err(|_| unavailable())
}

fn exchange(input: &mut impl Write, output: &mut impl Read, frame: &[u8]) -> io::Result<Value> {
    if frame.len() != FRAME { return Err(io::ErrorKind::InvalidInput.into()); }
    input.write_all(frame)?;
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
    if slot.child.is_none() { slot.child = Some(worker()?); }
    let child = slot.child.as_mut().ok_or_else(unavailable)?;
    let mut input = child.stdin.take().ok_or_else(|| Fault::new("EBUSY","Detector busy"))?;
    let mut output = child.stdout.take().ok_or_else(unavailable)?;
    drop(slot);
    let result = exchange(&mut input, &mut output, body);
    let mut slot = SLOT.lock().map_err(|_| unavailable())?;
    if slot.owner.as_deref()!=Some(id) { return Err(unavailable()); }
    match result {
        Ok(boxes) => {
            let child = slot.child.as_mut().ok_or_else(unavailable)?;
            child.stdin = Some(input);
            child.stdout = Some(output);
            Ok((boxes,vec![]))
        }
        Err(_) => { slot.stop(); Err(unavailable()) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn bounded_fixed_size_channel() {
        let frame=vec![0;FRAME];
        let mut sent=vec![];
        let ok=exchange(&mut sent,&mut &b"\x02\0\0\0[]"[..],&frame).unwrap();
        assert!(ok.as_array().unwrap().is_empty());
        assert_eq!(sent.len(),FRAME);
        assert!(exchange(&mut sent,&mut &[][..],&frame[1..]).is_err());
        for packet in [&b"\x02\0\0\0["[..],b"\xff\xff\xff\xff",b"\x02\0\0\0{}"] {
            assert!(exchange(&mut sent,&mut &packet[..],&frame).is_err());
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
}
