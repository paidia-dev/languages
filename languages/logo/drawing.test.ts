import { expect, it } from "vitest";
import { Drawing } from "./drawing.ts";

/** What is in the drawing after its background. */
async function drawn(draw: (on: Drawing) => void): Promise<string> {
  const on = new Drawing(100, 100);
  on.setTransform(1, 0, 0, -1, 50, 50);
  draw(on);
  return (await on.svg()).replace(/^<svg[^>]*>|<\/svg>$/g, "");
}
const line = (on: Drawing, ...points: [number, number][]) => {
  on.beginPath();
  for (const [i, [x, y]] of points.entries()) i === 0 ? on.moveTo(x, y) : on.lineTo(x, y);
  on.stroke();
};

it("joins the steps of one look, and leaves out what is off the canvas", async () => {
  const svg = await drawn((on) => {
    line(on, [0, 0], [0, 10]);
    line(on, [0, 10], [10, 10]);
    line(on, [200, 0], [200, 10]);
    on.strokeStyle = 'r"ed';
    line(on, [0, 0], [0, 0]);
  });
  expect(svg).toBe(
    '<path fill="none" stroke="#000000" stroke-width="1" d="M50 50L50 40L60 40"/>' +
      '<path fill="none" stroke="r&quot;ed" stroke-width="1" d="M50 50L50 50"/>',
  );
});

it("draws arcs in the canvas's direction, a whole circle too", async () => {
  const arc = (from: number, to: number, back: boolean) =>
    drawn((on) => {
      on.beginPath();
      on.arc(0, 0, 10, from, to, back);
      on.stroke();
    });
  // From the top clockwise, as ARC 90 10 draws it.
  expect(await arc(Math.PI / 2, 0, true)).toContain(
    'd="M50 40A10 10 0 0 1 57.07 42.93A10 10 0 0 1 60 50"',
  );
  expect(await arc(0, 2 * Math.PI, false)).toContain(
    'd="M60 50A10 10 0 0 0 40 50A10 10 0 0 0 60 50"',
  );
});

it("writes text where the turtle stands, and erases in white", async () => {
  const svg = await drawn((on) => {
    on.save();
    on.translate(5, 5);
    on.scale(1, -1);
    on.font = '14px "Fira & Co"';
    on.fillText("a <\u0007b", 0, 0);
    on.restore();
    on.globalCompositeOperation = "destination-out";
    line(on, [0, 0], [1, 0]);
  });
  expect(svg).toContain(
    '<text xml:space="preserve" transform="matrix(1 0 0 1 55 45)" x="0" y="0" font-size="14"',
  );
  expect(svg).toContain('font-family="&quot;Fira &amp; Co&quot;" fill="#000000">a &lt;b</text>');
  expect(svg).toContain('stroke="#ffffff"');
});

it("says what needs a canvas", () => {
  expect(() => new Drawing(1, 1).floodFill(0, 0)).toThrow("FILL needs a canvas");
});
