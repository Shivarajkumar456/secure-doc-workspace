import mongoose from 'mongoose';
import dotenv from 'dotenv';
import User from './models/User';
import { hashPassword } from './utils/crypto';
import connectDB from './utils/db';

dotenv.config();

const seedUsers = async () => {
  await connectDB();

  const usersToSeed = [
    { name: 'Alice Admin', email: 'alice@demo.com', password: 'password123', role: 'admin' as const },
    { name: 'Bob Editor', email: 'bob@demo.com', password: 'password123', role: 'editor' as const },
    { name: 'Charlie Editor', email: 'charlie@demo.com', password: 'password123', role: 'editor' as const },
    { name: 'David Viewer', email: 'david@demo.com', password: 'password123', role: 'viewer' as const },
  ];

  for (const userData of usersToSeed) {
    const existingUser = await User.findOne({ email: userData.email });
    if (!existingUser) {
      const hashedPassword = await hashPassword(userData.password);
      await User.create({ ...userData, password: hashedPassword });
      console.log(`✅ User ${userData.email} seeded.`);
    } else {
      if (!existingUser.name) {
        existingUser.name = userData.name;
        await existingUser.save();
        console.log(`🔄 Updated missing name for ${userData.email}.`);
      } else {
        console.log(`⏭  User ${userData.email} already exists.`);
      }
    }
  }

  console.log('User seeding complete.');
  mongoose.disconnect();
};

seedUsers().catch(err => {
  console.error('Seed failed:', err);
  process.exit(1);
});
