import mongoose from "mongoose";


const orderItemSchema = new mongoose.Schema(
    {
        product: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Product",
            required: true
        },

        productName: {
            type: String,
            required: true,
            trim: true
        },

        image: {
            type: String,
            default: ""
        },

// Final unit price actually charged after product offer
price: {
    type: Number,
    required: true,
    min: 0
},

// Price before applying a product-specific offer
priceBeforeOffer: {
    type: Number,
    default: null,
    min: 0
},

// Product offer snapshot at purchase time
offerName: {
    type: String,
    trim: true,
    default: ""
},

offerDiscountPercentage: {
    type: Number,
    default: 0,
    min: 0,
    max: 90
},

offerDiscountPerUnit: {
    type: Number,
    default: 0,
    min: 0
},

        quantity: {
            type: Number,
            required: true,
            min: 1
        },

        size: {
            type: String,
            required: true,
            trim: true
        },

        // ITEM STATUS
        status: {
            type: String,
            enum: ["ACTIVE", "CANCELLED"],
            default: "ACTIVE"
        },

        // CANCELLATION DETAILS
        cancellationReason: {
            type: String,
            trim: true,
            default: ""
        },

        cancellationDescription: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        otherCancellationReason: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },



        // INDIVIDUAL PRODUCT REFUND DETAILS
        refundStatus: {
            type: String,
            enum: [
                "NOT_INITIATED",
                "PENDING",
                "PROCESSED",
                "FAILED"
            ],
            default: "NOT_INITIATED"
        },

        refundAmount: {
            type: Number,
            default: 0,
            min: 0
        },

            refundDestination: {
            type: String,
            enum: ["ORIGINAL", "WALLET"],
            default: "ORIGINAL"
        },

        razorpayRefundId: {
            type: String,
            default: null
        },

        refundInitiatedAt: {
            type: Date,
            default: null
        },

        refundProcessedAt: {
            type: Date,
            default: null
        },



        // RETURN DETAILS
        returnStatus: {
            type: String,
            enum: [
                "NONE",
                "REQUESTED",
                "APPROVED",
                "REJECTED",
                "COMPLETED"
            ],
            default: "NONE"
        },

        returnReason: {
            type: String,
            trim: true,
            default: ""
        },

        otherReturnReason: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        returnDescription: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        returnRequestedAt: {
            type: Date,
            default: null
        },

        // ADMIN DECISION ON THE RETURN
        returnRejectionReason: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        returnDecidedAt: {
            type: Date,
            default: null
        }
    },
    { _id: false }
);

const deliveryAddressSchema = new mongoose.Schema(
    {
        fullName: {
            type: String,
            required: true
        },

        street: {
            type: String,
            required: true
        },

        city: {
            type: String,
            required: true
        },

        state: {
            type: String,
            required: true
        },

        pincode: {
            type: String,
            required: true
        },

        phone: {
            type: String,
            required: true
        }
    },
    { _id: false }
);


const orderSchema = new mongoose.Schema(
    {
        orderId: {
            type: String,
            unique: true,
            required: true,
            immutable: true,
            index: true
        },

        user: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "User",
            required: true
        },

        items: {
            type: [orderItemSchema],
            required: true,
            validate: {
                validator: items => items.length > 0,
                message: "An order must contain at least one product."
            }
        },

        deliveryAddress: {
            type: deliveryAddressSchema,
            required: true
        },

        // ORDER PRICING DETAILS
        totalAmount: {
            type: Number,
            required: true,
            min: 0
        },

        // ORIGINAL AMOUNT ACTUALLY PAID
        amountPaid: {
            type: Number,
            default: 0,
            min: 0
        },

        // SPLIT PAYMENT: part taken from the ZEITELLE Wallet
        walletAmountUsed: {
            type: Number,
            default: 0,
            min: 0
        },

        // SPLIT PAYMENT: part paid through Razorpay
        // (0 on older orders, which means the whole totalAmount was online)
        razorpayAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        subtotal: {
            type: Number,
            required: true,
            min: 0
        },

        taxAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        shippingCharge: {
            type: Number,
            default: 0,
            min: 0
        },

        originalTotal: {
            type: Number,
            required: true,
            default: 0
        },

        discount: {
            type: Number,
            required: true,
            default: 0
        },


        // COUPON DETAILS
        coupon: {
            type: mongoose.Schema.Types.ObjectId,
            ref: "Coupon",
            default: null
        },

        couponCode: {
            type: String,
            trim: true,
            uppercase: true,
            default: ""
        },

        couponDiscount: {
            type: Number,
            default: 0,
            min: 0
        },

        // CHECKOUT DETAILS
        checkoutType: {
            type: String,
            enum: ["BUY_NOW", "CART"],
            required: true
        },

        // PAYMENT DETAILS
        paymentMethod: {
            type: String,
            enum: ["COD", "RAZORPAY", "WALLET"],
            required: true
        },

        paymentStatus: {
            type: String,
            enum: [
                "PENDING",
                "PAID",
                "FAILED",
                "REFUND_PENDING",
                "REFUNDED"
            ],
            default: "PENDING"
        },

        razorpayOrderId: {
            type: String,
            default: null
        },

        razorpayPaymentId: {
            type: String,
            default: null
        },

        // REFUND DETAILS
        refundStatus: {
            type: String,
            enum: [
                "NOT_INITIATED",
                "PENDING",
                "PROCESSED",
                "FAILED"
            ],
            default: "NOT_INITIATED"
        },

        refundDestination: {
            type: String,
            enum: ["ORIGINAL", "WALLET"],
            default: "ORIGINAL"
        },

        razorpayRefundId: {
            type: String,
            default: null
        },

        refundAmount: {
            type: Number,
            default: 0,
            min: 0
        },

        refundReason: {
            type: String,
            trim: true,
            default: ""
        },

        refundInitiatedAt: {
            type: Date,
            default: null
        },

        refundProcessedAt: {
            type: Date,
            default: null
        },




        // REFUND TRANSACTION HISTORY
        refundTransactions: [
            {
                razorpayRefundId: {
                    type: String,
                    default: null
                },

                amount: {
                    type: Number,
                    required: true,
                    min: 0
                },

                reason: {
                    type: String,
                    trim: true,
                    default: ""
                },

                refundDestination: {
                    type: String,
                    enum: ["ORIGINAL", "WALLET"],
                    default: "ORIGINAL"
                },

                status: {
                    type: String,
                    enum: [
                        "PENDING",
                        "PROCESSED",
                        "FAILED"
                    ],
                    default: "PENDING"
                },

                itemIndexes: {
                    type: [Number],
                    default: []
                },

                initiatedAt: {
                    type: Date,
                    default: Date.now
                },

                processedAt: {
                    type: Date,
                    default: null
                }
            }
        ],

        // ORDER STATUS
        orderStatus: {
            type: String,
            enum: [
                "PENDING",
                "PLACED",
                "CONFIRMED",
                "PROCESSING",
                "SHIPPED",
                "OUT_FOR_DELIVERY",
                "DELIVERED",
                "CANCELLED"
            ],
            default: "PLACED"
        },

        // CANCELLATION DETAILS
        cancellationReason: {
            type: String,
            trim: true,
            default: ""
        },

        cancellationDescription: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        otherCancellationReason: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },



        // RETURN DETAILS
        returnStatus: {
            type: String,
            enum: [
                "NONE",
                "REQUESTED",
                "APPROVED",
                "REJECTED",
                "COMPLETED"
            ],
            default: "NONE"
        },

        returnReason: {
            type: String,
            trim: true,
            default: ""
        },

        otherReturnReason: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        returnDescription: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        returnRequestedAt: {
            type: Date,
            default: null
        },

        // ADMIN DECISION ON THE RETURN
        returnRejectionReason: {
            type: String,
            trim: true,
            default: "",
            maxlength: 500
        },

        returnDecidedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);


const Order = mongoose.model("Order", orderSchema);

export default Order;