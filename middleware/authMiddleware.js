import jwt from "jsonwebtoken"
import User from "../models/userModel.js"
import { setMessage } from "../utils/message.js"

export const authMiddleware = async(req,res,next)=>{
    try{

        res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private")

        res.setHeader("Pragma", "no-cache")
        res.setHeader("Expires", "0")

        const token = req.cookies.token

        if(!token){
            return res.redirect("/login")
        }

        const decoded = jwt.verify(token,process.env.JWT_SECRET)

        const user = await User.findById(decoded.userId)

        //User dosent exists
        if(!user){
            res.clearCookie("token", {
                httpOnly: true,
                secure: false,
                sameSite: "lax", 
                path: "/"
            })

            return res.redirect("/login")

        }

        //Check whether user is blocked
        if(user.isBlocked){
            console.log("Blocked user attempted access:", user.email)

            //flash message
            setMessage(res,"error", "Your account has been blocked. Please contact ZEITTELE Help")

            res.clearCookie("token", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path: "/"
            })

            return res.redirect("/login?blocked=true")

        }

        //Store user ID for controllers
        req.userId = user._id

        req.user = user 
        next()

    }catch(error){

        console.error("JWT error:", error.message)
        
        res.clearCookie("token", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/"
        })

        return res.redirect("/login")

    }
}