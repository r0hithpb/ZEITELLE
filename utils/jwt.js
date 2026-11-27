import jwt from "jsonwebtoken"

export const generateToken = (userId)=>{
    return jwt.sign(
        { userId },
        process.env.JWT_SECRET, 
        { expiresIn: "1d" }
    )
}

//Password reser Token
export const generatePasswordResetToken = (userId)=>{
    return jwt.sign(
        {
            userId,
            purpose: "password-reset"
        },
        process.env.JWT_SECRET,
        {
            expiresIn: "10m"
        }
    )
}

//Admin Token
export const generateAdminToken = (adminId)=>{
    return jwt.sign(
        {adminId},
        process.env.JWT_SECRET,
        {expiresIn: "1d"}
    )
}

export const generateAdminResetToken = (adminId)=>{
    return jwt.sign({
        adminId, purpose: "admin-password-reset"
    },
    process.env.JWT_SECRET,
    {
        expiresIn: "10m"
    }
)
}