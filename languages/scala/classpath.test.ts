import { describe, expect, it } from "vitest";
import { namesIn } from "./classpath.ts";

describe("namesIn", () => {
  it("reads the classes of a method descriptor", () => {
    expect(namesIn("(Ljava/lang/String;[Ljava/util/List;I)Ljava/lang/Object;")).toEqual([
      "java/lang/String",
      "java/util/List",
      "java/lang/Object",
    ]);
  });

  it("reads a generic signature's classes and their arguments", () => {
    expect(namesIn("<T:Ljava/lang/Object;>(Ljava/util/Map<TT;Ljava/lang/Integer;>;)V")).toEqual([
      "java/lang/Object",
      "java/util/Map",
      "java/lang/Integer",
    ]);
  });
});
