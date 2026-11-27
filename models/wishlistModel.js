
import mongoose from "mongoose";

const wishlistSchema = new mongoose.Schema(
    {
        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true,
            unique: true
        },

        products: [
            {
                product: {
                    type: mongoose.Schema.Types.ObjectId,
                    ref: "Product",
                    required: true
                },

                size: {
                    type: String,
                    required: true,
                    trim: true
                }
            }
        ]
    },
    {
        timestamps: true
    }
);

const Wishlist = mongoose.model("Wishlist", wishlistSchema);

export default Wishlist;
