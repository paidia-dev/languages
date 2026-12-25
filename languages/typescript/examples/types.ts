interface Circle {
  kind: "circle";
  radius: number;
}

interface Rectangle {
  kind: "rectangle";
  width: number;
  height: number;
}

type Shape = Circle | Rectangle;

/** In each case the shape has the type of that kind. Add a kind to `Shape`, and a case is missing. */
function area(shape: Shape): number {
  switch (shape.kind) {
    case "circle":
      return Math.PI * shape.radius ** 2;
    case "rectangle":
      return shape.width * shape.height;
  }
}

/** Works for a list of anything, and gives back one of the same type. */
function largest<T>(items: readonly T[], size: (item: T) => number): T | undefined {
  let best: T | undefined;
  for (const item of items) if (best === undefined || size(item) > size(best)) best = item;
  return best;
}

const shapes: Shape[] = [
  { kind: "circle", radius: 1.5 },
  { kind: "rectangle", width: 2, height: 3 },
  { kind: "rectangle", width: 4, height: 4 },
];

for (const shape of shapes) console.log(`${shape.kind}: ${area(shape).toFixed(2)}`);

// The type says that a list may have no largest: `?.` allows for it.
console.log("the largest is a", largest(shapes, area)?.kind);
