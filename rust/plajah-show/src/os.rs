//! Small things asked of Windows.
use windows::{core::*, Win32::{Foundation::*, System::{Diagnostics::Debug::*, Threading::*}}};

/// This thread makes sound: it goes first.
pub fn hurry() { unsafe { let mut i = 0; let _ = AvSetMmThreadCharacteristicsW(w!("Pro Audio"), &mut i).map(|h| { let _ = AvSetMmThreadPriority(h, AVRT_PRIORITY_CRITICAL); }); } }
unsafe extern "system" fn leave(p: *const EXCEPTION_POINTERS) -> i32 { let c = p.as_ref().and_then(|p| p.ExceptionRecord.as_ref()).map_or(0xC000_0005, |r| r.ExceptionCode.0 as u32); let _ = TerminateProcess(GetCurrentProcess(), c); 1 }
/// If it must die, at once: Windows' crash report would hold the sound up for seconds.
pub fn die_quickly() { unsafe {
    SetErrorMode(SEM_FAILCRITICALERRORS | SEM_NOGPFAULTERRORBOX); SetUnhandledExceptionFilter(Some(leave)); let _ = SetPriorityClass(GetCurrentProcess(), HIGH_PRIORITY_CLASS);
    let old = std::panic::take_hook();
    // Only the threads that make the show take the player down with them; the watchdog brings it back.
    std::panic::set_hook(Box::new(move |i| { old(i); if std::thread::current().name().is_some_and(|n| n.starts_with("show-")) { let _ = TerminateProcess(GetCurrentProcess(), 7); } }));
} }
pub fn alive(pid: u64) -> bool { pid != 0 && unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid as u32).map(|h| { let r = WaitForSingleObject(h, 0) == WAIT_TIMEOUT; let _ = CloseHandle(h); r }).unwrap_or(false) } }
pub fn end(pid: u64) { unsafe { if let Ok(h) = OpenProcess(PROCESS_TERMINATE | PROCESS_SYNCHRONIZE, false, pid as u32) { let _ = TerminateProcess(h, 1); WaitForSingleObject(h, 1000); let _ = CloseHandle(h); } } }
pub fn random() -> String { use windows::Win32::Security::Cryptography::*; let mut b = [0u8; 24]; unsafe { let _ = BCryptGenRandom(None, &mut b, BCRYPT_USE_SYSTEM_PREFERRED_RNG); } b.iter().map(|x| format!("{x:02x}")).collect() }
/// One of these at a time. False when somebody already has it.
pub fn only(name: &str) -> bool { unsafe { match CreateMutexW(None, true, &HSTRING::from(name)) { Ok(_h) => GetLastError() != ERROR_ALREADY_EXISTS, Err(_) => false } } }
