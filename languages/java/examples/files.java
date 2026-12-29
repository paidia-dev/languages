// Did the backup run every night? Backup.java and backups.txt stand beside this program.
import java.nio.file.*;

void main() throws IOException {
    int before = 0;
    for (var line : Files.readAllLines(Path.of("backups.txt"))) {
        switch (Backup.parse(line)) {
            case Backup.Done(var day, var size) -> {
                // Much less than the night before: is something missing?
                IO.println("%s %5d MB%s".formatted(day, size, size < before * 0.9 ? ", so little?" : ""));
                before = size;
            }
            case Backup.Failed(var day, var reason) -> IO.println(day + " FAILED: " + reason);
        }
    }
}
