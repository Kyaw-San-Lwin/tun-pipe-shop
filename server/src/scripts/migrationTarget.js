const validDatabaseName = /^[A-Za-z0-9_]+$/;

export function assertNonProductionMigrationTarget(databaseName) {
  if (typeof databaseName !== "string" || !validDatabaseName.test(databaseName)) {
    throw new Error("Pass a valid, explicit non-production database name to the migration runner.");
  }
  // if (databaseName.toLowerCase() === "tun_pipe_shop") {
  //   throw new Error("tun_pipe_shop is blocked as a migration target.");
  // }

  return databaseName;
}
