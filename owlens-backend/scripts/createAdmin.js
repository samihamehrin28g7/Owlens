// Usage:  node scripts/createAdmin.js admin@example.com "Admin Name"
// Password is read from ADMIN_PASSWORD or prompted (hidden). If the email already exists, that user is promoted.
const readline = require('readline');
const bcrypt = require('bcryptjs');
const config = require('../config/env');
const { connectDB, disconnectDB } = require('../config/db');
const { User } = require('../models');

function promptHidden(q) {
  return new Promise((resolve) => {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: true });
    rl._writeToOutput = (s) => { if (s.includes(q)) process.stdout.write(s); }; // mute typed characters
    rl.question(q, (a) => { rl.close(); process.stdout.write('\n'); resolve(a); });
  });
}

(async () => {
  const [email, name = 'Administrator'] = process.argv.slice(2);
  if (!email) {
    console.error('Usage: node scripts/createAdmin.js <email> ["Full Name"]');
    process.exit(1);
  }
  try {
    await connectDB(config.MONGO_URI);
    const existing = await User.findOne({ email: email.toLowerCase() });
    if (existing) {
      existing.role = 'admin';
      existing.status = 'active';
      await existing.save();
      console.log(`Promoted existing user ${existing.email} to admin`);
      return;
    }
    const password = process.env.ADMIN_PASSWORD || (await promptHidden('Admin password (min 8 chars): '));
    if (!password || password.length < 8) throw new Error('Password must be at least 8 characters');
    await User.create({ name, email, passwordHash: await bcrypt.hash(password, 12), role: 'admin' });
    console.log(`Admin ${email} created`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
})();
