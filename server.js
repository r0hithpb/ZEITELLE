import "dotenv/config";

import app from "./app.js";
import connectDb from "./config/db.js";
import { verifyEmailConnection } from "./services/emailService.js";

const PORT = 5555;

const startServer = async () => {

    try {

        await connectDb();

        // Check Gmail login at startup so OTP problems show immediately
        await verifyEmailConnection();

        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}/signup`);
        });

    } catch (error) {

        console.error("Failed to connect server:", error);

    }

};

startServer();