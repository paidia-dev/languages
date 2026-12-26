// Item.java and stock.txt stand beside this program.
import java.nio.file.*;

void main() throws IOException {
    var items = new ArrayList<Item>();
    for (var line : Files.readAllLines(Path.of("stock.txt"))) {
        var part = line.split(" ");
        items.add(new Item(part[0], Integer.parseInt(part[1]), Double.parseDouble(part[2])));
    }

    for (var item : items) IO.println(String.format("%-8s%4d", item.name(), item.count()));
    var worth = items.stream().mapToDouble(Item::worth).sum();
    IO.println(String.format("All of it is worth %.2f.", worth));
}
