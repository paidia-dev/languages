// threads, waits; the launcher
static volatile boolean ready;
interface Counts { void add(int k); }
static class Counter { int n; public synchronized void add(int k) { n += k; } }
static class Both extends Counter implements Counts { }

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
    sleeping.interrupt();
    sleeping.join();
    var waiting = new Thread(() -> {
        while (!ready) Thread.onSpinWait();
        IO.println("ready");
    });
    waiting.start();
    Thread.sleep(20);
    ready = true;
    waiting.join();
    var own = ThreadLocal.withInitial(() -> 7);
    own.set(8);
    var other = new Thread(() -> IO.println("its own " + own.get()));
    other.start();
    other.join();
    IO.println(own.get() + " " + new java.util.WeakHashMap<>(java.util.Map.of("a", 1)));
    IO.println(new Vector<>(List.of(1)) + " " + Collections.synchronizedMap(new HashMap<>(Map.of(1, 2))));
    var count = new int[1];
    var holding = new Thread(() -> {
        synchronized (count) {
            try { Thread.sleep(20); } catch (InterruptedException e) { return; }
            count[0]++;
        }
    });
    var asking = new Thread(() -> { synchronized (count) { count[0]++; } });
    holding.start();
    asking.start();
    holding.join();
    asking.join();
    IO.println("both " + count[0]);
    var shared = new Both();
    Counts counts = shared;
    var keeping = new Thread(() -> {
        synchronized (shared) { try { Thread.sleep(20); } catch (InterruptedException e) { return; } }
    });
    var adding = new Thread(() -> { for (int i = 1; i < 4; i++) { counts.add(i); IO.println("added " + i); } });
    keeping.start();
    adding.start();
    adding.join();
    IO.println("total " + shared.n);
    var failing = new Thread(() -> { throw new IllegalStateException("in a thread"); }, "T1");
    failing.start();
    failing.join();
    new Thread(() -> {
        try { Thread.sleep(50); } catch (InterruptedException e) { return; }
        IO.println("still here");
    }).start();
    throw new IllegalStateException("main ends, the others do not");
}
