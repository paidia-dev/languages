// threads, daemons; the launcher
void main() throws InterruptedException {
    var named = new Thread(() -> IO.println("in " + Thread.currentThread().getName()));
    IO.println(named.getName() + " " + named.isAlive() + " " + new Thread("mine").getName() + " " + Thread.currentThread().getName());
    named.join();
    named.start();
    named.join();
    try { named.start(); } catch (IllegalThreadStateException e) { IO.println("twice: " + e.getMessage()); }
    IO.println(named.isAlive() + " " + named.getPriority() + " " + Thread.currentThread());
    var sleeping = new Thread(() -> {
        try { Thread.sleep(1000); } catch (InterruptedException e) { IO.println("interrupted"); }
    });
    sleeping.start();
    try { sleeping.start(); } catch (IllegalThreadStateException e) { IO.println("started"); }
    try { sleeping.setDaemon(true); } catch (IllegalThreadStateException e) { IO.println("too late"); }
    sleeping.interrupt();
    sleeping.join();
    var own = ThreadLocal.withInitial(() -> 7);
    own.set(8);
    var other = new Thread(() -> IO.println("its own " + own.get()));
    other.start();
    other.join();
    IO.println(own.get() + " " + new java.util.WeakHashMap<>(java.util.Map.of("a", 1)));
    var failing = new Thread(() -> { throw new IllegalStateException("in a thread"); }, "T1");
    failing.start();
    failing.join();
    var endless = new Thread(() -> {
        while (true)
            try { Thread.sleep(1000); } catch (InterruptedException e) { return; }
    });
    endless.setDaemon(true);
    endless.start();
    new Thread(() -> {
        try { Thread.sleep(50); } catch (InterruptedException e) { return; }
        IO.println("still here");
    }).start();
    throw new IllegalStateException("main ends, the others do not");
}
