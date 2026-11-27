import multer from "multer"

//multer storage
const storage = multer.memoryStorage()

//file filter
const fileFilter = (req,file,cb)=>{
    const allowedTypes = [
        "image/jpeg",
        "image/jpg",
        "image/png", 
        "image/webp"
    ]

    if(allowedTypes.includes(file.mimetype)){
        cb(null, true)
    }else{
        cb(new Error("Only JPG, JPEG, PNG and WEBP are allowed"))
    }
}

//multer config
const upload = multer({
    storage: storage,
    fileFilter: fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024
    }
})

export default upload