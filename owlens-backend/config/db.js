const mongoose = require('mongoose');

async function connectDB(uri = process.env.MONGO_URI) {
  if (!uri) throw new Error('MONGO_URI is not set');

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    // Build indexes automatically in development only.
    // In production, create them once during deployment.
    autoIndex: process.env.NODE_ENV !== 'production',
  });

  console.log(`MongoDB connected: ${mongoose.connection.name}`);
  return mongoose.connection;
}

async function disconnectDB() {
  await mongoose.disconnect();
}

module.exports = { connectDB, disconnectDB };
