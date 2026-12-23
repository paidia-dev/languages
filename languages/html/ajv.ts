/**
 * What html-validate gets in place of `ajv` when the worker is built. It checks its configuration and
 * its table of elements against a schema with it, and Ajv writes a function for each schema and has
 * it evaluated, which no worker of this package may do. Both are fixed here, and the unit tests run
 * with the real one.
 */
export default class Ajv {
  addMetaSchema(): this {
    return this;
  }
  addKeyword(): this {
    return this;
  }
  getSchema(): undefined {}
  compile(schema: unknown) {
    return Object.assign(() => true, { schema, errors: null });
  }
}
