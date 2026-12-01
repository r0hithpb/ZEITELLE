import "dotenv/config";
import mongoose from "mongoose";
import Referral from "../models/referralModel.js";
import { processSignupReferralReward } from "../services/referralService.js";

// ONE-TIME SCRIPT. Run:  node scripts/settlePendingReferrals.js
const run = async () => {
    await mongoose.connect(process.env.MONGO_URI);

    const waiting = await Referral.find({
        status: { $in: ["PENDING", "QUALIFIED"] }
    }).select("referredUser");

    console.log(`Referrals waiting for a reward: ${waiting.length}`);

    let paid = 0;

    for (const item of waiting) {
        try {
            const result = await processSignupReferralReward(
                item.referredUser,
                { force: true }
            );

            if (result) {
                paid++;
                console.log(`  paid referral ${result._id} -> ${result.status}`);
            }
        } catch (error) {
            console.error(`  failed for referral ${item._id}:`, error.message);
        }
    }

    console.log(`Done. Referrals paid: ${paid}`);

    await mongoose.disconnect();
};

run().catch(error => {
    console.error("Settle failed:", error);
    process.exit(1);
});