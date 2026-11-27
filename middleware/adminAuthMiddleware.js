import jwt from "jsonwebtoken"
import Admin from "../models/adminModel.js"
import { setMessage } from "../utils/message.js"

export const adminAuthMiddleware = async (req,res,next)=>{
    try{
        
        //Cache control
        res.set("Cache-Control", "no-store, no-cache, must-revalidate, private")
        res.set("Pragma", "no-cache")
        res.set("Expires", "0")

        const token = req.cookies.adminToken

        //No admin token
        if(!token){

            setMessage(res,"error","Please login as admin")
            return res.redirect("/admin/login")
        }

        //Verify token
        const decoded = jwt.verify(token, process.env.JWT_SECRET)


        //Find Admin
        const admin = await Admin.findById(decoded.adminId)

        if(!admin){

            res.clearCookie("adminToken", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path: "/"
            })

            setMessage(res,"error", "Admin account not found")
            return res.redirect("/admin/login")
        }

        //Admin is inactive
        if(admin.isActive !== "true"){

            res.clearCookie("adminToken", {
                httpOnly: true,
                secure: false,
                sameSite: "lax",
                path:  "/"
            })

            setMessage(res,"error", "Your account is inactive")
            return res.redirect("/admin/login")

        }

        //Store admin ID
        req.adminId = admin._id
        req.admin = admin


        next()
    }catch(error){
        console.error("Admin JWT Error:", error.message)

        res.clearCookie("adminToken", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: "/"
        })

        setMessage(res,"error", "Your admin section has expired. Please login again")
        return res.redirect("/admin/login")
    }
}