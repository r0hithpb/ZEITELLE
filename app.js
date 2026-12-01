import express from "express"
import cookieParser from "cookie-parser"
import passport from "passport"

import "./config/passport.js"

import authRoutes from "./routes/user/authRoutes.js"
import referralRoutes from "./routes/user/referralRoutes.js";
import userRoutes from "./routes/user/userRoutes.js"
import infoRoutes from "./routes/user/infoRoutes.js";
import adminAuthRoutes from "./routes/admin/adminAuthRoutes.js"
import adminUserRoutes from "./routes/admin/adminUserRoutes.js"
import adminDashboardRoutes from "./routes/admin/adminDashboardRoutes.js"
import adminProductRoutes from "./routes/admin/adminProductRoutes.js"
import productRoutes from "./routes/user/productRoutes.js"
import cartRoutes from "./routes/user/cartRoutes.js"
import wishlistRoutes from "./routes/user/wishlistRoutes.js";
import adminCategoryRoutes from "./routes/admin/adminCategoryRoutes.js";
import adminOrderRoutes from "./routes/admin/adminOrderRoutes.js";
import adminCouponRoutes from "./routes/admin/adminCouponRoutes.js";
import adminOfferRoutes from "./routes/admin/adminOfferRoutes.js";


import { getHomePage } from "./controllers/user/homeController.js"
import { authMiddleware } from "./middleware/authMiddleware.js"
import { cartCountMiddleware } from "./middleware/cartCountMiddleware.js"
import { messageMiddleware } from "./middleware/messageMiddleware.js"
import orderRoutes from "./routes/user/orderRoutes.js";



const app = express();



// Basic middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));


app.use(cookieParser())

app.use(cartCountMiddleware)

app.use(messageMiddleware)

app.set("view engine", "ejs")
app.use(express.static("public"))


//Passport
app.use(passport.initialize())

//User home
app.get("/", authMiddleware, getHomePage)

//User routes
app.use("/", referralRoutes);
app.use("/", authRoutes)
app.use("/", userRoutes)
app.use("/", infoRoutes)
app.use("/cart", cartRoutes)
app.use("/wishlist", wishlistRoutes)


//Admin Routes 
app.use("/", adminAuthRoutes)
app.use("/", adminUserRoutes)
app.use("/", adminDashboardRoutes)
app.use("/", adminProductRoutes)
app.use("/", adminCategoryRoutes)
app.use("/", adminOrderRoutes);
app.use("/", adminCouponRoutes);
app.use("/", adminOfferRoutes);
app.use("/", productRoutes)
app.use("/orders", orderRoutes);


export default app