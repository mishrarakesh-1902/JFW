// Executed by mongosh inside the database container, including after restarts.
const admin = db.getSiblingDB('admin')
const hello = admin.runCommand({ hello: 1 })
if (!hello.setName && !hello.isreplicaset) quit(1) // temporary standalone initialization
admin.auth(process.env.MONGO_INITDB_ROOT_USERNAME, process.env.MONGO_INITDB_ROOT_PASSWORD)
if (!hello.setName) {
  admin.runCommand({ replSetInitiate: { _id: 'rs0', members: [{ _id: 0, host: 'mongo:27017' }] } })
  quit(1)
}
if (hello.setName !== 'rs0' || !hello.isWritablePrimary) quit(1)
const app = db.getSiblingDB('jobsforwomen')
if (!app.getUser('jfw')) {
  app.createUser({ user: 'jfw', pwd: process.env.JFW_PASSWORD,
    roles: [{ role: 'readWrite', db: 'jobsforwomen' }] })
}
quit(0)
