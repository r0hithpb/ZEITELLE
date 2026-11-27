import "dotenv/config";

import app from "./app.js";
import connectDb from "./config/db.js";

const PORT = 5555;

const startServer = async () => {

    try {

        await connectDb();

        app.listen(PORT, () => {
            console.log(`Server running at http://localhost:${PORT}/signup`);
        });

    } catch (error) {

        console.error("Failed to connect server:", error);

    }

};

startServer();