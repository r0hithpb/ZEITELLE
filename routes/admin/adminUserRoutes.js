import express from "express"

import{
    getUsers,
    getEditUserPage,
    editUser,
    blockUser,
    unblockUser,
    deleteUser
} from "../../controllers/admin/adminUserController.js"

import{
    adminAuthMiddleware
} from "../../middleware/adminAuthMiddleware.js"


import adminNoCache from "../../middleware/adminNoCache.js"

const router = express.Router()

router.use(adminNoCache)

//Edit customer page
router.get("/admin/users", adminAuthMiddleware, getUsers)


//Edit customer page
router.get("/admin/users/edit/:id", adminAuthMiddleware, getEditUserPage)


//Edit customer
router.post("/admin/users/edit/:id", adminAuthMiddleware, editUser)


//Block customer
router.post("/admin/users/block/:id", adminAuthMiddleware, blockUser)


//Unblock customer
router.post("/admin/users/unblock/:id", adminAuthMiddleware, unblockUser)


//Unblock customer
router.post("/admin/users/delete/:id", adminAuthMiddleware, deleteUser)





export default router