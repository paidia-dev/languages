// files
void main() throws IOException {
    var file = new File("notes.txt");
    try (var out = new PrintWriter(new FileWriter(file))) {
        out.println("one");
        out.printf("%d é%n", 2);
    }
    try (var in = new BufferedReader(new FileReader("notes.txt"))) {
        for (String line; (line = in.readLine()) != null; ) IO.println(line);
    }
    try (var in = new Scanner(file)) {
        IO.println(in.next() + " " + in.nextInt());
    }
    try (var out = new FileOutputStream(file, true)) {
        out.write('3');
    }
    try (var in = new FileInputStream(file)) {
        IO.println(in.read() + " " + file.length());
    }
    var path = java.nio.file.Path.of("notes.txt");
    IO.println(java.nio.file.Files.readString(path).length() + " " + java.nio.file.Files.readAllLines(path));
    IO.println(file.delete() + " " + file.exists());
    try {
        new FileReader("notes.txt");
    } catch (FileNotFoundException e) {
        IO.println("no file");
    }
}
