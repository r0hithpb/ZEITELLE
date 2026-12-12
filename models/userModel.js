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

        // IMPORTANT: no `default: null` here.
        // A unique + sparse index only ignores users where the field is MISSING.
        // If it is stored as null, the second unverified signup crashes with
        // E11000 duplicate key (referralCode: null) and no OTP is sent.
        referralCode: {
            type: String,
            unique: true,
            sparse: true,
            uppercase: true,
            trim: true
        },


        referralToken: {
            type: String,
            unique: true,
            sparse: true,
            trim: true
        },

        pendingReferralCode: {
            type: String,
            default: null,
            uppercase: true,
            trim: true
        },


        pendingReferralToken: {
            type: String,
            default: null,
            trim: true
        },

        pendingReferralMethod: {
            type: String,
            enum: ["LINK", "CODE", null],
            default: null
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

        failedLoginAttempt:{
            type: Number,
            default: 0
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