/**
 * The page that a stylesheet is shown on when no HTML file is beside it: a few of the elements that a
 * rule is most often written for, without a style.
 */
export const DEFAULT_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <title>A page to style</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <header>
    <h1>A heading</h1>
    <nav><a href="#list">The list</a> <a href="#form">The form</a></nav>
  </header>
  <main>
    <p class="intro">A paragraph with <strong>strong</strong> and <em>stressed</em> words.</p>
    <ul id="list">
      <li>One</li>
      <li>Two</li>
      <li>Three</li>
    </ul>
    <form id="form">
      <label>Name <input name="name"></label>
      <button type="button">Send</button>
    </form>
    <table>
      <thead><tr><th>Fruit</th><th>Price</th></tr></thead>
      <tbody>
        <tr><td>Apple</td><td>2</td></tr>
        <tr><td>Pear</td><td>3</td></tr>
      </tbody>
    </table>
  </main>
  <footer>A footer</footer>
</body>
</html>
`;
