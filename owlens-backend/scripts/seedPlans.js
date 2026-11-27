require('dotenv').config();
const { connectDB, disconnectDB } = require('../config/db');
const { Plan } = require('../models');

// Appendix C defaults. Admins change them later from the dashboard (FR-14); re-running this script never overwrites those edits.
const plans = [
  {
    name: 'Free',
    description: 'For getting started',
    price: 0,
    papersPerMonth: 3,
    chatMessagesPerPaper: 20,
    features: ['Standard table/equation/figure extraction', 'Open-access and abstract citation checks', 'Text export'],
  },
  {
    name: 'Premium',
    description: 'For active research',
    featured: true,
    price: 500,
    papersPerMonth: 30,
    chatMessagesPerPaper: null, // unlimited (fair use)
    features: ['Priority extraction with vision model', 'Full-text citation checks', 'User-uploaded cited papers', 'Text and PDF export'],
  },
];

(async () => {
  try {
    await connectDB();
    for (const plan of plans) {
      await Plan.updateOne({ name: plan.name }, { $setOnInsert: plan }, { upsert: true });
    }
    console.log('Plans seeded');
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  } finally {
    await disconnectDB();
  }
})();
