import Product from "../../models/productModel.js"
import User from "../../models/userModel.js"
import { setMessage } from "../../utils/message.js"

//Get customer managenment page
export const getUsers = async(req,res)=>{
    try{

        const search = req.query.search?.trim() || ""




        const page = parseInt(req.query.page) || 1 

        const limit = 5

        const skip = (page-1) * limit

        //Search Filter
        let filter = {}
        if(search){
            filter = {
                $or: [
                    {
                        firstName: {
                            $regex: search,
                            $options: "i"
                        }
                    },
                    {
                        lastName: {
                            $regex: search,
                            $options: "i"
                        }
                    }
                ]
            }
        }






        //Get lates user first
        const users = await User.find(filter)
        .sort({createdAt: -1})
        .skip(skip)
        .limit(limit)

        //Total users
        const totalUsers = await User.countDocuments(filter)

        const totalPages = Math.ceil(totalUsers/limit)

        //Customer statistics
        const activeCustomers = await User.countDocuments({
            isBlocked: false
        })

        const blockedCustomers = await User.countDocuments({
            isBlocked: true 
        })

        const verifiedCustomers = await User.countDocuments({
            isVerified: true 
        })

        //Render customer page
        res.render("admin/users", {
            users,
            search,
            currentPage: page,
            totalPages,
            totalUsers,
            activeCustomers,
            blockedCustomers,
            verifiedCustomers
        })

    }catch(error){

        console.error("Error fetching users:", error)

        setMessage(res,"error", "Unable to load users")

        return res.redirect("/admin/dashboard")

    }
}


//Get edit user page
export const getEditUserPage = async(req,res)=>{
    try{

        const {id} = req.params

        const user = await User.findById(id)

        if(!user){
            setMessage(res,"error", "Customer not found")

            return res.redirect("/admin/users")
        }

        res.render("admin/editUser", {
            user
        })


    }catch(error){
        console.error("Error loading edit user page:", error)

        setMessage(res,"error", "Unable to load customer")

        return res.redirect("/admin/users")
    }
}


//Edit user
export const editUser = async(req,res)=>{
    try{

        const {id} = req.params

        const {
            firstName,
            lastName
        } = req.body

        //Validation
        if(!firstName || !lastName){
            setMessage(res,"error:", "First name, last name and email are required")

            return res.redirect(`/admin/users/edit/${id}`)
        }


        //Find user

        const user = await User.findById(id)

        if(!user){
            setMessage(res,"error", "Customer not found")

            return res.redirect("/admin/users")
        }


        //Update user
        user.firstName = firstName.trim()

        user.lastName = lastName.trim()

        await user.save()

        setMessage(res,"success", "Customer updated successfully")

        return res.redirect("/admin/users")

    }catch(error){

        console.error("Error updating user:", error)

        setMessage(res,"error", "Unable to update customer")

        return res.redirect("/admin/users")

    }
}

//Block User
export const blockUser = async(req,res)=>{
    try{

        const {id} = req.params

        const user = await User.findById(id)

        if(!user){
            setMessage(res,"error", "Customer not found")

            return res.redirect("/admin/users")
        }

        user.isBlocked = true

        await user.save()

        setMessage(res,"success", "Customer blocked successfully")

        return res.redirect("/admin/users")

    }catch(error){

        console.error("error", "Unable to block customer")

        setMessage(res,"error", "Unable to block customer")

        return res.redirect("/admin/users")

    }
}


//Unblock user
export const unblockUser = async(req,res)=>{
    try{
        const {id} = req.params

        const user = await User.findById(id)

        if(!user){
            setMessage(res,"error", "Customer not found")

            return res.redirect("/admin/users")
        }

        user.isBlocked = false 

        await user.save()

        setMessage(res,"success", "Customer unblocked successfully")

        return res.redirect("/admin/users")

    }catch(error){

        console.error("Error unblocking user:", error)

        setMessage(res,"error", "Unable to unblock customer")

        return res.redirect("/admin/users")
    }
}


//Delete User
export const deleteUser = async(req,res)=>{
    try{

        const {id} = req.params

        const user = await User.findById(id)

        if(!user){
            setMessage(res,"error", "Customer not found")

            return res.redirect("/admin/users")
        }

        await User.findByIdAndDelete(id)

        setMessage(res,"success", "Customer deleted successfully")

        return res.redirect("/admin/users")

    }catch(error){

        console.error("Error deleting user:", error)

        setMessage(res,"error", "Unable to delete customer")

        return res.redirect("/admin/users")

    }
}







