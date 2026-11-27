import jwt from "jsonwebtoken"

export const guestMiddleware = (req,res,next)=>{

    //Prevent login/signup pages from being cached
    res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, private")

    res.setHeader("Pragma", "no-cache")
    res.setHeader("Expires", "0")

    const token = req.cookies.token 

    //No JWT user is a guest
    if(!token){
        return next()
    }

    try{

        //Verify JWT
        jwt.verify(token, process.env.JWT_SECRET)

        //JWT valid - user already logged in
        return res.redirect("/")

    }catch(error){

        //JWT invalid/expired
        console.log("Guest middleware JWT error:", error.message)

        res.clearCookie("token", {
            httpOnly: true,
            secure: false,
            sameSite: "lax",
            path: '/'
        })
        return next()

    }

}