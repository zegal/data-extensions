# data-extensions

Pluggable library to extend mongoose schemas to serve metadata and save metadata
---

Metadata: supported
 -- "data" using FieldDefinitions
 -- "tags": array of strings

# Include this in your project package.json like this:

```
  "dependencies": {
    ......
    "data-extensions": "git+https://data-extensions-token:qieTnfr6_GE76heKp892@git.dragonlaw.com.hk/zegal/back-end/data-extensions.git#master"
    ......
  },

```

# Then initialize once

```
init(<mongoose DB objections>, <options>, <router>);

```

Sample options:

{data: {
    schemaName: [your name or default to "data"]
 },
 tags: {
    schemaName: [your name or default to "tags"]
 }
}

If you modify the schemaName, the effect will be

  MyObject {
    [schemaName]: {}
  }

If inlineWithObject == false it will create a new collection called [schemaName]; each document in that new collection will still be:
  {
    refId:
    origin:
    data:
  }

# Then extend your schemas


## Mongoose 9

This package requires Node.js 20.19.0 or newer and declares Mongoose
`^9.13.4` as a peer dependency. Install Mongoose in the consuming service
and pass its Mongoose instance or connection to `init(database, router, options)`.
Models register on that supplied database; the development dependency supports
this repository's tests and standalone demo.

Queries returning updated documents use `returnDocument: "after"`. The metadata
save/update/delete hooks return promises and preserve the source database's
casting and validation.

Run `npm ci` followed by `npm test` for the database-free regression tests.
The existing MongoDB integration suite runs when `MONGO_DB_DEN` is set; it can
also be selected with `npm run test:integration`. Without a URI, that suite is
skipped. Regression tests exercise real Mongoose models and middleware, replacing
only the database transport.

Requiring Mongoose 9 drops support for consumers using earlier major versions.
Publish this change in a new major package release before updating consumers.
