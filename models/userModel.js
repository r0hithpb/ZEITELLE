import mongoose from "mongoose";




const userSchema = new mongoose.Schema(
    {
        firstName: {
            type: String,
            required: true,
            trim: true
        },
        
        lastName:{
            type: String,
            required: true,
            trim: true
        },

        email: {
            type: String,
            required: true,
            unique: true,
            lowercase: true,
            trim : true
        },

        password: {
            type: String,
            required: false 
        },

        googleId: {
            type: String,
            default: null
        },

        profileImage: {
            type: String,
            default: ""
        },

        phone: {
            type: String,
            default: ""
        },

        address:[
            {
                fullName: {
                    type: String,
                    trim: true,
                    default: ""
                },

                phone: {
                    type: String,
                    trim: true,
                    default: ""
                },
                street: {
                    type: String,
                    trim: true,
                    default: ""
                },
                city: {
                    type: String,
                    trim: true,
                    default: ""
                },
                state: {
                    type: String,
                    trim: true,
                    default: ""
                },
                pincode: {
                    type: String,
                    trim: true,
                    default: ""
                },
                isDefault: {
                    type: Boolean,
                    default: false
                }
            }
        ],

        isVerified: {
            type: Boolean,
            default: false 
        },

        isBlocked: {
            type: Boolean,
            default: false 
        },

        otp: {
            type: String,
            default: null 
        },

        otpExpiresAt: {
            type: Date,
            default: null 
        },

        emailChangeOtp: {
            type: String,
            default: null
        },

        emailChangeOtpExpiresAt: {
            type: Date,
            default: null 
        },

        pendingEmail: {
            type: String,
            default: null,
            lowercase: true,
            trim: true

        }

    },
    {
        timestamps: true
    }
)

const User = mongoose.model("User", userSchema)

export default User