import { Schema } from "effect";

// Stable codes and exit codes are in RFC-0004 section 5.

/** The stored schema version is lower than the app expects (exit 3). */
export class SchemaOutdated extends Schema.TaggedError<SchemaOutdated>()(
  "SchemaOutdated",
  {
    stored: Schema.Number,
    expected: Schema.Number,
  },
) {
  readonly code = "schema_outdated" as const;
  get message() {
    return `Database schema version ${this.stored} is older than the version ${this.expected} this app expects. Run kb migrate.`;
  }
}

/** The stored schema version is higher than the app expects (exit 3). */
export class SchemaTooNew extends Schema.TaggedError<SchemaTooNew>()(
  "SchemaTooNew",
  {
    stored: Schema.Number,
    expected: Schema.Number,
  },
) {
  readonly code = "schema_too_new" as const;
  get message() {
    return `Database schema version ${this.stored} is newer than the version ${this.expected} this app expects. Update the app.`;
  }
}
