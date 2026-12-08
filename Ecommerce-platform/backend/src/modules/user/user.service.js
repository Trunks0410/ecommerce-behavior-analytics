import db from "../../database/models/index.js";

const getUserProfileById = (id) => {
  return new Promise(async (resolve, reject) => {
    try {
      let userAccount = await db.User.findByPk(id, {
        attributes: ["loyalty_points", "email", "phone", "role_id"],
        include: [
          { model: db.Role, as: "role", attributes: ["role_name"] },
          { model: db.UserProfile, as: "profile" }
        ],
      });
      
      if (userAccount) {
        let userProfile = userAccount.profile ? userAccount.profile.toJSON() : {};
        resolve({
          ...userProfile,
          loyalty_points: userAccount.loyalty_points,
          email: userAccount.email,
          phone: userAccount.phone,
          role_id: userAccount.role_id,
          role: userAccount.role ? userAccount.role.role_name : null,
        });
      } else {
        resolve(null);
      }
    } catch (error) {
      reject(error);
    }
  });
};

const updateUserProfile = (data) => {
  return new Promise(async (resolve, reject) => {
    try {
      console.log("data.user_id:", data.user_id);
      
      // Update User table for phone number
      if (data.phone !== undefined) {
        let userAccount = await db.User.findByPk(data.user_id);
        if (userAccount) {
          await userAccount.update({ phone: data.phone || null });
        }
      }

      let userProfile = await db.UserProfile.findOne({
        where: { user_id: data.user_id },
      });
      if (userProfile) {
        await userProfile.update({
          full_name: data.full_name !== undefined ? data.full_name : userProfile.full_name,
          birthday: data.date_of_birth !== undefined ? (data.date_of_birth || null) : userProfile.birthday,
          gender: data.gender !== undefined ? data.gender : userProfile.gender,
          avatar_url: data.avatar_url || userProfile.avatar_url,
          cover_url: data.cover_url || userProfile.cover_url,
          shipper_shop_id: data.shipper_shop_id !== undefined ? (data.shipper_shop_id || null) : userProfile.shipper_shop_id,
          operating_areas: data.operating_areas !== undefined ? data.operating_areas : userProfile.operating_areas,
        });
        
        userProfile.dataValues.phone = data.phone; // Attach phone to response
        resolve(userProfile);
      } else {
        // If not found, create one
        userProfile = await db.UserProfile.create({
          user_id: data.user_id,
          full_name: data.full_name || null,
          birthday: data.date_of_birth || null,
          gender: data.gender || null,
          avatar_url: data.avatar_url || null,
          cover_url: data.cover_url || null,
          shipper_shop_id: data.shipper_shop_id || null,
          operating_areas: data.operating_areas || null,
        });
        
        userProfile.dataValues.phone = data.phone; // Attach phone to response
        resolve(userProfile);
      }
    } catch (error) {
      reject(error);
    }
  });
};

const getFavorites = async (userId) => {
  return await db.Wishlist.findAll({
    where: { user_id: userId },
    include: [
      {
        model: db.Product,
        as: "product",
        include: [
          {
            model: db.ProductImage,
            as: "images",
            where: { is_primary: true },
            required: false,
          }
        ]
      }
    ],
    order: [["added_at", "DESC"]],
  });
};

const MAX_VIEWED_PRODUCTS = 100;

const upsertViewedProduct = async (userId, productId, viewedAt = new Date()) => {
  const uid = Number(userId);
  const pid = Number(productId);
  if (!Number.isFinite(uid) || uid <= 0 || !Number.isFinite(pid) || pid <= 0) return;

  // Deduplicate: delete existing record for (user_id, product_id) then insert fresh at the top
  await db.UserViewedProduct.destroy({
    where: { user_id: uid, product_id: pid },
  });
  await db.UserViewedProduct.create({
    user_id: uid,
    product_id: pid,
    viewed_at: viewedAt instanceof Date ? viewedAt : new Date(viewedAt),
  });

  // Enforce max 100 records (FIFO/LRU eviction of oldest items)
  const overflow = await db.UserViewedProduct.findAll({
    where: { user_id: uid },
    attributes: ["id"],
    order: [
      ["viewed_at", "DESC"],
      ["id", "DESC"],
    ],
    offset: MAX_VIEWED_PRODUCTS,
  });

  if (overflow.length > 0) {
    await db.UserViewedProduct.destroy({
      where: { id: overflow.map((row) => row.id) },
    });
  }
};

const getViewedProducts = async (userId) => {
  return await db.UserViewedProduct.findAll({
    where: { user_id: userId },
    include: [
      {
        model: db.Product,
        as: "product",
        required: true,
        include: [
          {
            model: db.ProductImage,
            as: "images",
            where: { is_primary: true },
            required: false,
          }
        ]
      }
    ],
    order: [
      ["viewed_at", "DESC"],
      ["id", "DESC"],
    ],
    limit: MAX_VIEWED_PRODUCTS,
  });
};

export default {
  getUserProfileById,
  updateUserProfile,
  getFavorites,
  upsertViewedProduct,
  getViewedProducts,
};
