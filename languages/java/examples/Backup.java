/** A line of the log: `2026-12-24 ok 4210` or `2026-12-25 failed disk full`. */
sealed interface Backup {
    record Done(String day, int megabytes) implements Backup {}
    record Failed(String day, String reason) implements Backup {}

    static Backup parse(String line) {
        var part = line.split(" ", 3);
        return part[1].equals("ok")
            ? new Done(part[0], Integer.parseInt(part[2]))
            : new Failed(part[0], part[2]);
    }
}
