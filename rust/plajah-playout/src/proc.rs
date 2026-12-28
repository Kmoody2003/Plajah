//! Starting and ending our own processes, and only our own.
use std::{os::windows::process::CommandExt, path::Path, process::Command};
use windows::Win32::{Foundation::*, System::Threading::*};
pub fn spawn(dir: &Path, args: &[&str]) -> Option<u32> { Command::new(std::env::current_exe().ok()?).arg(args[0]).arg(dir).args(&args[1..]).creation_flags(0x0800_0000).spawn().ok().map(|c| c.id()) }
pub fn alive(pid: u64) -> bool { if pid == 0 { return false; } unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid as u32).is_ok_and(|h| { let r = WaitForSingleObject(h, 0) == WAIT_TIMEOUT; let _ = CloseHandle(h); r }) } }
/// Only ever a process this channel started: the id comes from our own block of memory, and its name is checked.
pub fn end(pid: u64) { unsafe { if let Ok(h) = OpenProcess(PROCESS_TERMINATE | PROCESS_QUERY_LIMITED_INFORMATION, false, pid as u32) {
    let mut b = [0u16; 1024]; let mut n = 1024; let me = std::env::current_exe().ok().and_then(|p| p.file_name().map(|f| f.to_string_lossy().to_lowercase())).unwrap_or_default();
    if QueryFullProcessImageNameW(h, PROCESS_NAME_WIN32, windows::core::PWSTR(b.as_mut_ptr()), &mut n).is_ok() && String::from_utf16_lossy(&b[..n as usize]).to_lowercase().ends_with(&me) { let _ = TerminateProcess(h, 9); }
    let _ = CloseHandle(h);
} } }
