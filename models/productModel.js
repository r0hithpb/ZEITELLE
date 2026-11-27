import mongoose from "mongoose";

const productSchema = new mongoose.Schema(
    {
        productName: {
            type: String,
            required: true,
            trim: true
        },
        description: {
            type: String,
            required: true,
            trim: true
        },
        category: {
            type: String,
            required: true,
            trim: true 
        },
        gender :{
            type: String,
            required: true,
            enum:["Men", "Women", "Unisex"],
            trim: true
        },
        waterResistance: {
            type: Number,
            required: true,
            min: 0
        },
        warrantyPeriod:{
            type: String,
            required: true,
            trim: true
        },
        brand: {
            type: String,
            required: true,
            trim: true 
        },
        price:{
            type: Number,
            required: true,
            min: 0.01
        },

        orginalPrice: {
            type: Number,
            min: 0.01,
            default: null 
        },

        discountPercentage: {
            type: Number,
            min: 0,
            max: 99,
            default: 0
        },

        stock: {
            type: Number,
            required: true,
            min: 0,
            default: 0,
            validate:{
                validator: Number.isInteger,
                message: "Stock must be a whole number"
            }
        },

        size: {
            type: String,
            required: true,
            trim: true
        },

        caseDiameters: {
            type: [{
                type: Number,
                min: 1,
                max: 100
            }],
            required: true,
            validate: {
                validator: function (values) {
                    return (
                        Array.isArray(values) &&
                        values.length > 0 &&
                        values.every(
                            value =>
                                Number.isFinite(value) &&
                                value >= 1 &&
                                value <= 100
                        ) &&
                        new Set(values).size === values.length
                    );
                },
                message: "Select at least one valid, unique case diameter."
            }
        },

        variants:{
            type:[

                {
                    caseDiameter: {
                        type: Number,
                        required: true,
                        min: 1,
                        max: 100
                    },
                    stock: {
                        type: Number,
                        required: true,
                        min: 0,
                        default: 0
                    }
                }
            ],
            default: [],
            validate: {
                validator: function(variants){
                    if(!Array.isArray(variants)){
                        return false 
                    }
                    const diameters = variants.map(
                        varient => varient.caseDiameter
                    )
                    return(
                        diameters.every(
                            diameter =>
                                Number.isFinite(diameter) &&
                            diameter >= 1 &&
                            diameter <= 100
                        )&&
                        new Set(diameters).size === diameters.length
                    )
                },
                message: "Each case diameter must have a unique inventory entry."
            }
        },

        image: [
            {
                type: String
            }
        ],
        isDeleted: {
            type: Boolean,
            default: false 
        }
    },
    {
        timestamps: true 
    }
)

const Product = mongoose.model("Product", productSchema)
export default Product