// How the launcher prints an exception that nobody catches.
class Custom extends RuntimeException {
    Custom(String message, Throwable cause) { super(message, cause); }
    @Override public String toString() { return "Custom[" + getMessage() + "]"; }
}

class Door implements AutoCloseable {
    public void close() { throw new IllegalStateException("the door is stuck"); }
}

void open(int depth) {
    if (depth > 0) open(depth - 1);
    else
        try (var door = new Door()) {
            throw new IllegalArgumentException("inside");
        }
}

void main() {
    try {
        open(2);
    } catch (RuntimeException inside) {
        var circular = new Exception("again", inside);
        inside.initCause(circular);
        throw new Custom("outside", inside);
    }
}
