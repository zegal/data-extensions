function fixture(useConnection = false) {
  jest.resetModules();
  const mongoose = require("mongoose");
  const api = require("../src");
  const database = useConnection
    ? mongoose.createConnection()
    : new mongoose.Mongoose();
  const routes = [];
  const router = {};
  for (const method of ["get", "post", "put"]) {
    router[method] = (path, ...handlers) => {
      routes.push({ method, path, handler: handlers[handlers.length - 1] });
    };
  }
  api.init(database, router, {});
  const schema = new mongoose.Schema({ name: String });
  api.extendMetaData({
    name: "employee",
    schema,
    metamodels: ["tags"],
    options: { root: "/employees", inlineWithObject: false },
  });
  const Employee = database.model("employee", schema);
  const Tag = database.model("tags");
  const id = new mongoose.Types.ObjectId();
  Employee.collection.find = jest.fn(() => ({
    toArray: async () => [{ _id: id, name: "Example" }],
  }));
  Tag.collection.find = jest.fn(() => ({ toArray: async () => [] }));
  return { mongoose, database, schema, routes, Employee, Tag, id };
}

beforeEach(() => {
  jest.spyOn(console, "log").mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

test.each([false, true])(
  "registers models on the consumer's supplied database (connection: %s)",
  (useConnection) => {
    const { mongoose, database, Employee, Tag } = fixture(useConnection);
    expect(mongoose.version).toMatch(/^9\./);
    expect(database.modelNames().sort()).toEqual([
      "employee",
      "fieldDefinitions",
      "fieldSchema",
      "metadata",
      "tags",
    ]);
    expect(Tag.base).toBe(database.base || database);
    expect(Employee.db).toBe(Tag.db);
  }
);

test("async validation/save hooks persist tags separately from the source document", async () => {
  const { Employee, Tag, id } = fixture();
  Employee.collection.insertOne = jest.fn(async (document) => ({
    acknowledged: true,
    insertedId: document._id,
  }));
  Tag.collection.updateOne = jest.fn(async () => ({
    acknowledged: true,
    matchedCount: 1,
    modifiedCount: 1,
  }));
  await Employee.create({ _id: id, name: "Example", tags: ["contract"] });
  expect(Employee.collection.insertOne.mock.calls[0][0].tags).toBeUndefined();
  expect(Tag.collection.updateOne).toHaveBeenCalledWith(
    { origin: "employee", refId: id },
    expect.objectContaining({
      $set: { tags: ["contract"], origin: "employee", refId: id },
    }),
    expect.objectContaining({ upsert: true })
  );
  expect(Tag.collection.updateOne.mock.calls[0][2]).not.toHaveProperty("new");
});

test("metadata write failures reject the save rather than completing early", async () => {
  const { Employee, Tag } = fixture();
  const failure = new Error("Metadata storage unavailable");
  Employee.collection.insertOne = jest.fn(async (document) => ({
    acknowledged: true,
    insertedId: document._id,
  }));
  Tag.collection.updateOne = jest.fn().mockRejectedValue(failure);
  await expect(
    Employee.create({ name: "Example", tags: ["contract"] })
  ).rejects.toBe(failure);
});

test.each(["updateOne", "updateMany"])(
  "%s query hooks archive and persist metadata using native promise queries",
  async (operation) => {
    const { Employee, Tag, id } = fixture();
    Employee.collection[operation] = jest.fn(async () => ({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    }));
    Tag.collection.updateMany = jest.fn(async () => ({
      acknowledged: true,
      matchedCount: 1,
      modifiedCount: 1,
    }));
    await Employee[operation](
      { _id: id },
      { $set: { name: "Updated", tags: ["updated"] } }
    );
    expect(Employee.collection[operation].mock.calls[0][1].$set).toEqual({
      name: "Updated",
    });
    expect(Tag.collection.updateMany).toHaveBeenCalledWith(
      { origin: "employee", refId: { $in: [id] } },
      expect.objectContaining({
        $set: { tags: ["updated"], origin: "employee" },
      }),
      expect.objectContaining({ upsert: true })
    );
    expect(Tag.collection.updateMany.mock.calls[0][2]).not.toHaveProperty(
      "new"
    );
  }
);

test("delete hooks await metadata cleanup for the affected source IDs", async () => {
  const { Employee, Tag, id } = fixture();
  Employee.collection.deleteOne = jest.fn(async () => ({
    acknowledged: true,
    deletedCount: 1,
  }));
  Tag.collection.deleteMany = jest.fn(async () => ({
    acknowledged: true,
    deletedCount: 1,
  }));
  await Employee.deleteOne({ _id: id });
  expect(Tag.collection.deleteMany).toHaveBeenCalledWith(
    { origin: "employee", refId: { $in: [id] } },
    expect.anything()
  );
});

test("tag routes cast string IDs and return the updated document without deprecated options", async () => {
  const { routes, Tag, id } = fixture();
  Tag.collection.findOneAndUpdate = jest.fn(async (filter, update) => ({
    _id: id,
    ...filter,
    tags: update.$set.tags,
  }));
  const route = routes.find(
    (item) => item.method === "put" && item.path === "/employees/:id/tags"
  );
  const send = jest.fn();
  await route.handler(
    { params: { id: String(id) }, body: { tags: ["updated"] }, headers: {} },
    { send }
  );
  expect(Tag.collection.findOneAndUpdate.mock.calls[0][0]).toEqual({
    origin: "employee",
    refId: id,
  });
  const options = Tag.collection.findOneAndUpdate.mock.calls[0][2];
  expect(options).toMatchObject({ upsert: true, returnDocument: "after" });
  expect(options).not.toHaveProperty("new");
  expect(send.mock.calls[0][0].tags.toObject()).toEqual(["updated"]);
});

test("field-definition writes return the updated hydrated definition", async () => {
  const { database, id } = fixture();
  const Definition = database.model("fieldDefinitions");
  Definition.collection.findOne = jest.fn(async (filter) => ({
    _id: id,
    code: filter.code,
    name: "Existing definition",
    inheritedFromCode: "contract",
    fields: [],
  }));
  Definition.collection.findOneAndUpdate = jest.fn(async (filter, update) => ({
    ...filter,
    code: "org-123",
    ...update.$set,
  }));
  const { saveFieldDefinition } = require("../src/lib/metadata");
  const { custom } = await saveFieldDefinition("contract", "org", "123", {
    fields: [],
    name: "Updated definition",
  });
  expect(custom.name).toBe("Updated definition");
  const options = Definition.collection.findOneAndUpdate.mock.calls[0][2];
  expect(options.returnDocument).toBe("after");
  expect(options).not.toHaveProperty("new");
});
