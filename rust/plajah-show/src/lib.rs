pub mod time; pub mod ring; pub mod shared; pub mod pcm; pub mod show; pub mod engine;
pub mod os; pub mod wasapi; pub mod asio; pub mod midi; pub mod player; pub mod link;

/// Another one of us, without a window.
pub fn spawn(dir: &std::path::Path, what: &str) -> Option<u32> {
    use std::{os::windows::process::CommandExt, process::{Command, Stdio}};
    Command::new(std::env::current_exe().ok()?).arg(what).arg(dir).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(0x0800_0000).spawn().ok().map(|c| c.id())
}
