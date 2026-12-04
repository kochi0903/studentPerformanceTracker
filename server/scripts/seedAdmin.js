import 'dotenv/config';
import { connectDB, disconnectDB } from '../src/config/db.js';
import User from '../src/models/User.js';

function parseArgs(argv) {
  let email = '';
  let name = '';
  const positional = [];

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--email' && i + 1 < argv.length) {
      email = argv[++i];
    } else if (arg.startsWith('--email=')) {
      email = arg.slice('--email='.length);
    } else if (arg === '--name' && i + 1 < argv.length) {
      name = argv[++i];
    } else if (arg.startsWith('--name=')) {
      name = arg.slice('--name='.length);
    } else if (!arg.startsWith('-')) {
      positional.push(arg);
    }
  }

  if (!email && positional.length > 0) {
    email = positional[0];
  }
  if (!email && process.env.ADMIN_EMAIL) {
    email = process.env.ADMIN_EMAIL;
  }

  const normalizedEmail = email.toLowerCase().trim();
  const resolvedName =
    name.trim() || (normalizedEmail ? normalizedEmail.split('@')[0] : '');

  return { email: normalizedEmail, name: resolvedName };
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function main() {
  const { email, name } = parseArgs(process.argv.slice(2));

  if (!email || !isValidEmail(email)) {
    console.error(
      'Usage: node scripts/seedAdmin.js --email <admin-email> [--name "<Full Name>"]'
    );
    console.error('Or set ADMIN_EMAIL in environment / server/.env.');
    process.exit(1);
  }

  const mongoUri =
    process.env.MONGODB_URI ||
    'mongodb://localhost:27017/student_performance_tracker_v2';

  try {
    await connectDB(mongoUri);
    const adminUser = await User.findOneAndUpdate(
      { email },
      {
        $set: {
          role: 'admin',
          isActive: true,
        },
        $setOnInsert: {
          email,
          name,
          assignedBatchIds: [],
        },
      },
      {
        upsert: true,
        new: true,
        runValidators: true,
      }
    );

    console.log(
      `Admin seeded successfully: email=${adminUser.email} role=${adminUser.role} id=${adminUser._id}`
    );
  } finally {
    await disconnectDB();
  }
}

main().catch((err) => {
  console.error('Failed to seed admin user:', err.message);
  process.exit(1);
});
