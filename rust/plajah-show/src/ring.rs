//! One writer, one reader, no locks: how anything gets into or out of the audio thread.
use std::{cell::UnsafeCell, mem::MaybeUninit, sync::{atomic::{AtomicUsize, Ordering::*}, Arc}};

struct Ring<T> { slots: Box<[UnsafeCell<MaybeUninit<T>>]>, w: AtomicUsize, r: AtomicUsize }
// Safety: the two positions keep the writer and the reader on different slots.
unsafe impl<T: Send> Sync for Ring<T> {}
unsafe impl<T: Send> Send for Ring<T> {}
pub struct Writer<T>(Arc<Ring<T>>);
pub struct Reader<T>(Arc<Ring<T>>);

pub fn ring<T: Send>(size: usize) -> (Writer<T>, Reader<T>) {
    let r = Arc::new(Ring { slots: (0..size).map(|_| UnsafeCell::new(MaybeUninit::uninit())).collect(), w: AtomicUsize::new(0), r: AtomicUsize::new(0) });
    (Writer(r.clone()), Reader(r))
}
impl<T> Writer<T> {
    /// Gives the value back when there is no room.
    pub fn push(&mut self, v: T) -> Result<(), T> {
        let w = self.0.w.load(Relaxed);
        if w.wrapping_sub(self.0.r.load(Acquire)) == self.0.slots.len() { return Err(v); }
        unsafe { (*self.0.slots[w % self.0.slots.len()].get()).write(v); }
        self.0.w.store(w.wrapping_add(1), Release);
        Ok(())
    }
}
impl<T> Reader<T> {
    pub fn pop(&mut self) -> Option<T> {
        let r = self.0.r.load(Relaxed);
        if r == self.0.w.load(Acquire) { return None; }
        let v = unsafe { (*self.0.slots[r % self.0.slots.len()].get()).assume_init_read() };
        self.0.r.store(r.wrapping_add(1), Release);
        Some(v)
    }
}
impl<T> Drop for Ring<T> {
    fn drop(&mut self) {
        let (mut r, w) = (*self.r.get_mut(), *self.w.get_mut());
        while r != w { unsafe { (*self.slots[r % self.slots.len()].get()).assume_init_drop(); } r = r.wrapping_add(1); }
    }
}
