import "dotenv/config";
import mongoose from "mongoose";

// ONE-TIME FIX. Run:  node scripts/fixReferralIndexes.js
// Removes referralCode / referralToken fields that were saved as null.
// Those nulls collide in the unique index and block new signups (no OTP).

const run = async () => {
    await mongoose.connect(process.env.MONGO_URI);

    const users = mongoose.connection.db.collection("users");

    const codeResult = await users.updateMany(
        { referralCode: null },
        { $unset: { referralCode: "" } }
    );

    const tokenResult = await users.updateMany(
        { referralToken: null },
        { $unset: { referralToken: "" } }
    );

    console.log("referralCode nulls removed:", codeResult.modifiedCount);
    console.log("referralToken nulls removed:", tokenResult.modifiedCount);

    await mongoose.disconnect();
    console.log("Done. Restart your server.");
};

run().catch(error => {
    console.error("Fix failed:", error);
    process.exit(1);
});