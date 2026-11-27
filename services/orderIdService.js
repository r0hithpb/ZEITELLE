
import Counter from "../models/counterModel.js";

export const generateOrderId = async () => {
    const year = new Date().getFullYear();

    const counter = await Counter.findOneAndUpdate(
        { _id: `order-${year}` },
        { $inc: { sequence: 1 } },
        {
            returnDocument: "after",
            upsert: true,
            setDefaultsOnInsert: true
        }
    );

    const sequence = String(counter.sequence).padStart(6, "0");

    return `ZT-${year}-${sequence}`;
};
