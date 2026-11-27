import "dotenv/config";
import mongoose from "mongoose";
import bcrypt from "bcrypt";
import Admin from "../models/adminModel.js";

const createAdmin = async () => {
    try {

        await mongoose.connect(process.env.MONGO_URI);
        console.log("MongoDB connected");

        const existingAdmin = await Admin.findOne({
            email: "roohizz1322@gmail.com"
        });

        if (existingAdmin) {
            console.log("Admin already exists");
            await mongoose.disconnect();
            process.exit(0);
        }

        // Hash admin password
        const hashedPassword = await bcrypt.hash(
            "Admin@123",
            10
        );

        // Create Admin
        const admin = new Admin({
            name: "Zeitelle Admin",
            email: "roohizz1322@gmail.com",
            password: hashedPassword,
            isActive: true
        });

        await admin.save();

        console.log("Admin created successfully");
        console.log("Email: roohizz1322@gmail.com");
        console.log("Password: Admin@123");

        await mongoose.disconnect();
        process.exit(0);

    } catch (error) {

        console.error("Error creating admin:", error);

        process.exit(1);
    }
};

createAdmin();