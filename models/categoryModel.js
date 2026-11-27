import mongoose from "mongoose";


const categorySchema = new mongoose.Schema(
    {
        name: {
            type: String,
            required: [true, "Category name is required"],
            trim: true,
            maxlength: [60, "Category name cannot exceed 60 characters"]
        },

        normalizedName: {
            type: String,
            required: true,
            unique: true,
            select: false 
        },


        description: {
            type: String,
            trim: true,
            maxlength: [300, "Description cannot exeed 300 characters"],
            default: ""
        },

        isActive: {
            type: Boolean,
            default: true,
        }
    },
    {
        timestamps: true
    }
)

categorySchema.pre("validate", function(){
    if(this.name){
        this.name = this.name.trim()
        this.normalizedName = this.name.toLowerCase()
    }
})


const Category = mongoose.model("Category", categorySchema)

export default Category