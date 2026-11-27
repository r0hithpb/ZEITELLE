import mongoose from "mongoose";

const offerSchema = new mongoose.Schema(
    {
        offerName: {
            type: String,
            required: true,
            trim: true,
            maxlength: 100
        },

        // "product" = applies to one product, "category" = applies to every
        // product in a category. Old offers have no value and count as "product".
        offerType: {
            type: String,
            enum: ["product", "category"],
            default: "product"
        },

        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            required: function () {
                return this.offerType !== "category";
            }
        },

        category: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Category",
            required: function () {
                return this.offerType === "category";
            }
        },

        discountPercentage: {
            type: Number,
            required: true,
            min: 1,
            max: 90
        },

        startDate: {
            type: Date,
            required: true
        },

        endDate: {
            type: Date,
            required: true
        },

        isActive: {
            type: Boolean,
            default: true
        }
    },
    { timestamps: true }
);

offerSchema.pre("validate", function () {
    if (
        this.startDate &&
        this.endDate &&
        this.endDate <= this.startDate
    ) {
        this.invalidate(
            "endDate",
            "Offer end date must be after the start date."
        );
    }
});

offerSchema.index({
    offerType: 1,
    category: 1,
    isActive: 1,
    startDate: 1,
    endDate: 1
});

offerSchema.index({
    product: 1,
    isActive: 1,
    startDate: 1,
    endDate: 1
});

const Offer = mongoose.model("Offer", offerSchema);

export default Offer;