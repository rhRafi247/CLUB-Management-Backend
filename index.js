import express from "express";
import cors from "cors";
import { createHmac, timingSafeEqual } from "node:crypto";
import { MongoClient, ObjectId } from "mongodb";
import "dotenv/config";

const port = process.env.PORT || 5000;
const app = express();
const isProduction =
  process.env.NODE_ENV === "production" || Boolean(process.env.VERCEL);

const envAllowedOrigins = (process.env.CLIENT_URL || "")
  .split(",")
  .map((item) => item.trim().replace(/\/+$/, ""))
  .filter(Boolean);

const allowedOrigins = Array.from(
  new Set([
    "http://localhost:3000",
    "https://club-management-topaz.vercel.app",
    ...envAllowedOrigins,
  ])
);

app.use(
  cors({
    origin(origin, callback) {
      const normalizedOrigin = origin ? origin.replace(/\/+$/, "") : "";
      if (
        !normalizedOrigin ||
        allowedOrigins.includes(normalizedOrigin) ||
        normalizedOrigin.startsWith("http://localhost:") ||
        normalizedOrigin.startsWith("http://127.0.0.1:")
      ) {
        return callback(null, true);
      }
      return callback(null, false);
    },
    credentials: true,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization"],
  })
);

app.use(express.json({ limit: "5mb" }));

const dbUser = process.env.DB_USER;
const dbPass = process.env.DB_PASS;
const jwtSecret = process.env.JWT_SECRET || process.env.BETTER_AUTH_SECRET;
const JWT_COOKIE_NAME = "ict_jwt_token";

if (!dbUser || !dbPass) {
  console.warn(
    "Warning: DB_USER or DB_PASS is missing in environment variables"
  );
}

if (!jwtSecret) {
  console.warn(
    "Warning: JWT_SECRET (matching BETTER_AUTH_SECRET in client/.env) is missing in environment variables"
  );
}

const mongoCache =
  globalThis.__ictMongoCache ||
  (globalThis.__ictMongoCache = { client: null, promise: null });

let courseCollection;
let allUserCollection;
let courseApplication;
let completedCourseCollection;
let selectedStudent;
let eventsCollection;
let projectCollection;
let galleryCollection;
let assignmentCollection;

function bindCollections(connectedClient) {
  const db = connectedClient.db("ict-management");
  courseCollection = db.collection("courses");
  allUserCollection = db.collection("user");
  courseApplication = db.collection("courseApplication");
  completedCourseCollection = db.collection("completedCourse");
  selectedStudent = db.collection("selectedStudent");
  eventsCollection = db.collection("events");
  projectCollection = db.collection("projects");
  galleryCollection = db.collection("gallery");
  assignmentCollection = db.collection("assignments");
}

export async function connectToMongoDB() {
  if (!dbUser || !dbPass) {
    throw new Error("DB_USER or DB_PASS is missing in environment variables");
  }

  if (mongoCache.client && courseCollection) {
    return mongoCache.client;
  }

  if (!mongoCache.promise) {
    const uri = `mongodb://${dbUser}:${dbPass}@ac-smszafa-shard-00-00.otfxitj.mongodb.net:27017,ac-smszafa-shard-00-01.otfxitj.mongodb.net:27017,ac-smszafa-shard-00-02.otfxitj.mongodb.net:27017/?ssl=true&replicaSet=atlas-6hz4wp-shard-0&authSource=admin`;
    const client = new MongoClient(uri, { maxPoolSize: 10 });

    mongoCache.promise = client
      .connect()
      .then((connectedClient) => {
        mongoCache.client = connectedClient;
        bindCollections(connectedClient);
        console.log("You successfully connected to MongoDB!");
        return connectedClient;
      })
      .catch((err) => {
        mongoCache.promise = null;
        mongoCache.client = null;
        console.error("Failed to connect to MongoDB:", err);
        throw err;
      });
  }

  const connectedClient = await mongoCache.promise;
  if (!courseCollection) {
    bindCollections(connectedClient);
  }
  return connectedClient;
}

// --------------------------------- Cookie & JWT Helper Functions ---------------------------------
function parseCookies(cookieHeader = "") {
  const cookies = {};
  if (!cookieHeader || typeof cookieHeader !== "string") return cookies;

  for (const part of cookieHeader.split(";")) {
    const eqIndex = part.indexOf("=");
    if (eqIndex === -1) continue;
    const key = part.slice(0, eqIndex).trim();
    const val = part.slice(eqIndex + 1).trim();
    if (!key) continue;
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

function fromBase64Url(input) {
  const normalized = String(input || "")
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const padding =
    normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  return Buffer.from(normalized + padding, "base64").toString("utf8");
}

function toBase64Url(input) {
  return Buffer.from(input)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function verifyJwtToken(token) {
  if (!jwtSecret || !token || typeof token !== "string") return null;

  const parts = token.split(".");
  if (parts.length !== 3) return null;

  try {
    const [encodedHeader, encodedPayload, encodedSignature] = parts;
    const header = JSON.parse(fromBase64Url(encodedHeader));
    if (header?.alg !== "HS256" || header?.typ !== "JWT") {
      return null;
    }

    const expectedSignature = toBase64Url(
      createHmac("sha256", jwtSecret)
        .update(`${encodedHeader}.${encodedPayload}`)
        .digest()
    );

    const actualBuf = Buffer.from(encodedSignature);
    const expectedBuf = Buffer.from(expectedSignature);
    if (
      actualBuf.length !== expectedBuf.length ||
      !timingSafeEqual(actualBuf, expectedBuf)
    ) {
      return null;
    }

    const payload = JSON.parse(fromBase64Url(encodedPayload));
    const now = Math.floor(Date.now() / 1000);
    if (typeof payload?.exp === "number" && payload.exp <= now) {
      return null;
    }

    return payload;
  } catch {
    return null;
  }
}

function normalizeRole(role) {
  if (role === "mentor") return "moderator";
  if (role === "student" || role === "moderator" || role === "admin") {
    return role;
  }
  return "student";
}

// টোকেন যাচাই করার মিডলওয়্যার ফাংশন (আগে কুকি থেকে চেক করবে, না থাকলে Authorization Bearer হেডার)
function verifyToken(req, res, next) {
  if (!jwtSecret) {
    return res
      .status(500)
      .send({ message: "Server configuration error: JWT_SECRET is missing" });
  }

  const cookies = parseCookies(req.headers.cookie);
  const cookieToken = cookies[JWT_COOKIE_NAME] || "";

  const authHeader = req.headers.authorization || "";
  const bearerToken = authHeader.startsWith("Bearer ")
    ? authHeader.slice(7).trim()
    : "";

  const token = cookieToken || bearerToken;

  if (!token) {
    return res
      .status(401)
      .send({ message: "Unauthorized: Token missing in cookie or header" });
  }

  const decoded = verifyJwtToken(token);
  if (!decoded) {
    return res
      .status(401)
      .send({ message: "Unauthorized: Invalid or expired token" });
  }

  req.user = {
    id: String(decoded.sub || ""),
    email: String(decoded.email || "").trim().toLowerCase(),
    name: String(decoded.name || ""),
    role: normalizeRole(decoded.role),
    studentId: String(decoded.studentId || ""),
  };

  next();
}

function requireRole(...allowedRoles) {
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).send({ message: "Unauthorized" });
    }
    if (!allowedRoles.includes(req.user.role)) {
      return res
        .status(403)
        .send({ message: "Forbidden: Insufficient role permissions" });
    }
    next();
  };
}

function isOwnerOrStaff(req, doc) {
  if (!req.user) return false;
  if (req.user.role === "admin" || req.user.role === "moderator") {
    return true;
  }
  const userEmail = req.user.email;
  const userStudentId = req.user.studentId;
  const docEmail = String(doc?.authorEmail || doc?.email || "")
    .trim()
    .toLowerCase();
  const docStudentId = String(doc?.studentId || "").trim();

  if (userEmail && docEmail && userEmail === docEmail) return true;
  if (userStudentId && docStudentId && userStudentId === docStudentId) return true;
  return false;
}

app.get("/", (req, res) => {
  res.send({
    message: "API is running",
    dbConfigured: Boolean(dbUser && dbPass),
  });
});

// Ensure MongoDB connection for all data routes (reused across Vercel warm invocations)
app.use(async (req, res, next) => {
  if (req.method === "OPTIONS" || req.path === "/jwt") {
    return next();
  }
  try {
    await connectToMongoDB();
    next();
  } catch (err) {
    console.error("Database connection error:", err);
    res.status(500).send({ message: "Database connection failed" });
  }
});

// --------------------------------- Save / Clear JWT in Cookie ---------------------------------
app.post("/jwt", (req, res) => {
  if (!jwtSecret) {
    return res
      .status(500)
      .send({ message: "Server configuration error: JWT_SECRET is missing" });
  }

  const token = String(req.body?.token || "").trim();
  const decoded = verifyJwtToken(token);

  if (!decoded) {
    return res.status(401).send({ message: "Invalid or expired token" });
  }

  res.cookie(JWT_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: isProduction ? "none" : "lax",
    secure: isProduction,
    path: "/",
    maxAge: 15 * 60 * 1000,
  });

  res.send({ success: true });
});

app.delete("/jwt", (req, res) => {
  res.clearCookie(JWT_COOKIE_NAME, {
    httpOnly: true,
    sameSite: isProduction ? "none" : "lax",
    secure: isProduction,
    path: "/",
  });
  res.send({ success: true });
});

// --------------------------------- All User (Moderator/Admin) -------------------------------------
app.get(
  "/users",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const result = await allUserCollection
        .find({}, { projection: { password: 0 } })
        .sort({ _id: -1 })
        .toArray();
      res.send(result);
    } catch (err) {
      console.error("Error fetching users:", err);
      res.status(500).send({ message: "Failed to fetch users" });
    }
  }
);

// ----------------------------------------------Gallery API-----------------------------------
app.get("/gallery", async (req, res) => {
  try {
    const gallery = await galleryCollection.find({}).sort({ _id: -1 }).toArray();
    res.send(gallery);
  } catch (err) {
    console.error("Error fetching gallery:", err);
    res.status(500).send({ message: "Failed to fetch gallery items" });
  }
});

app.post(
  "/gallery",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const data = req.body;
      if (!data || Object.keys(data).length === 0) {
        return res.status(400).send({ message: "Gallery data is required" });
      }
      const result = await galleryCollection.insertOne({
        ...data,
        createdAt: new Date(),
      });
      res.status(201).send(result);
    } catch (err) {
      console.error("Error adding gallery item:", err);
      res.status(500).send({ message: "Failed to add gallery item" });
    }
  }
);

app.put(
  "/gallery/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid gallery ID" });
      }

      // Never allow the client to overwrite _id
      const { _id, ...updates } = req.body ?? {};

      const result = await galleryCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: updates },
        { returnDocument: "after" }
      );

      if (!result) {
        return res.status(404).send({ message: "Gallery item not found" });
      }

      res.send(result);
    } catch (err) {
      console.error("Error updating gallery item:", err);
      res.status(500).send({ message: "Failed to update gallery item" });
    }
  }
);

app.delete(
  "/gallery/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid gallery ID" });
      }

      const result = await galleryCollection.deleteOne({
        _id: new ObjectId(id),
      });

      if (result.deletedCount === 0) {
        return res.status(404).send({ message: "Gallery item not found" });
      }

      res.send({
        deletedCount: result.deletedCount,
        acknowledged: result.acknowledged,
      });
    } catch (err) {
      console.error("Error deleting gallery item:", err);
      res.status(500).send({ message: "Failed to delete gallery item" });
    }
  }
);

// -----------------------------------Projects API-----------------------------------
app.get("/projects", async (req, res) => {
  try {
    const projects = await projectCollection.find({}).sort({ _id: -1 }).toArray();
    res.send(projects);
  } catch (err) {
    console.error("Error fetching projects:", err);
    res.status(500).send({ message: "Failed to fetch projects" });
  }
});

app.post("/projects", verifyToken, async (req, res) => {
  try {
    const data = req.body;
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send({ message: "Project data is required" });
    }
    const result = await projectCollection.insertOne({
      ...data,
      authorEmail: req.user.email || data.authorEmail || "",
      studentId: data.studentId || req.user.studentId || "",
      createdAt: new Date(),
    });
    res.status(201).send(result);
  } catch (err) {
    console.error("Error adding project:", err);
    res.status(500).send({ message: "Failed to add project" });
  }
});

app.put("/projects/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid project ID" });
    }

    const existing = await projectCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({ message: "Project not found" });
    }

    if (!isOwnerOrStaff(req, existing)) {
      return res
        .status(403)
        .send({ message: "Forbidden: You can only edit your own project" });
    }

    // Never allow the client to overwrite _id
    const { _id, ...updates } = req.body ?? {};

    const result = await projectCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updates },
      { returnDocument: "after" }
    );

    res.send(result);
  } catch (err) {
    console.error("Error updating project:", err);
    res.status(500).send({ message: "Failed to update project" });
  }
});

app.delete("/projects/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid project ID" });
    }

    const existing = await projectCollection.findOne({ _id: new ObjectId(id) });
    if (!existing) {
      return res.status(404).send({ message: "Project not found" });
    }

    if (!isOwnerOrStaff(req, existing)) {
      return res
        .status(403)
        .send({ message: "Forbidden: You can only delete your own project" });
    }

    const result = await projectCollection.deleteOne({
      _id: new ObjectId(id),
    });

    res.send({
      deletedCount: result.deletedCount,
      acknowledged: result.acknowledged,
    });
  } catch (err) {
    console.error("Error deleting project:", err);
    res.status(500).send({ message: "Failed to delete project" });
  }
});

// --------------------------------- Update User Role (Admin Only) ---------------------------------
const ALLOWED_USER_ROLES = new Set(["student", "moderator", "admin"]);

app.put(
  "/users/:id",
  verifyToken,
  requireRole("admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid user ID" });
      }

      const { role } = req.body ?? {};
      if (!ALLOWED_USER_ROLES.has(role)) {
        return res.status(400).send({ message: "Invalid role" });
      }

      const result = await allUserCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: { role, updatedAt: new Date() } },
        { returnDocument: "after", projection: { password: 0 } }
      );

      if (!result) {
        return res.status(404).send({ message: "User not found" });
      }

      res.send(result);
    } catch (err) {
      console.error("Error updating user role:", err);
      res.status(500).send({ message: "Failed to update user role" });
    }
  }
);

// --------------------------------- Course API -----------------------------------
app.get("/courses", async (req, res) => {
  try {
    const courses = await courseCollection.find({}).toArray();
    res.send(courses);
  } catch (err) {
    console.error("Error fetching courses:", err);
    res.status(500).send({ message: "Failed to fetch courses" });
  }
});

// --------------------------------- Course by ID ---------------------------------
app.get("/courses/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid course ID" });
    }

    const query = { _id: new ObjectId(id) };
    const result = await courseCollection.findOne(query);

    if (!result) {
      return res.status(404).send({ message: "Course not found" });
    }

    res.send(result);
  } catch (err) {
    console.error("Error fetching course:", err);
    res.status(500).send({ message: "Failed to fetch course" });
  }
});

function extractCourseId(value) {
  if (!value) return "";
  if (typeof value === "object" && value.$oid) return String(value.$oid);
  return String(value).trim();
}

async function adjustCourseSeats(courseId, delta) {
  const id = extractCourseId(courseId);
  if (!ObjectId.isValid(id)) return { found: false, seatsLeft: null };

  const courseObjectId = new ObjectId(id);
  const existingCourse = await courseCollection.findOne({ _id: courseObjectId });
  if (!existingCourse) return { found: false, seatsLeft: null };

  if (
    existingCourse.seatsLeft === undefined ||
    existingCourse.seatsLeft === null ||
    existingCourse.seatsLeft === ""
  ) {
    return { found: true, seatsLeft: null };
  }

  const parsedSeats = Number(existingCourse.seatsLeft);
  if (!Number.isFinite(parsedSeats)) {
    return { found: true, seatsLeft: null };
  }

  if (delta < 0) {
    if (typeof existingCourse.seatsLeft === "number") {
      const updated = await courseCollection.findOneAndUpdate(
        { _id: courseObjectId, seatsLeft: { $gte: Math.abs(delta) } },
        { $inc: { seatsLeft: delta } },
        { returnDocument: "after" }
      );
      if (!updated) {
        return { found: true, outOfSeats: true, seatsLeft: 0 };
      }
      return { found: true, outOfSeats: false, seatsLeft: updated.seatsLeft };
    }

    if (parsedSeats + delta < 0) {
      return { found: true, outOfSeats: true, seatsLeft: parsedSeats };
    }

    const nextSeats = Math.max(0, parsedSeats + delta);
    const updated = await courseCollection.findOneAndUpdate(
      { _id: courseObjectId },
      { $set: { seatsLeft: nextSeats } },
      { returnDocument: "after" }
    );
    return {
      found: true,
      outOfSeats: false,
      seatsLeft: updated?.seatsLeft ?? nextSeats,
    };
  }

  if (typeof existingCourse.seatsLeft === "number") {
    const updated = await courseCollection.findOneAndUpdate(
      { _id: courseObjectId },
      { $inc: { seatsLeft: delta } },
      { returnDocument: "after" }
    );
    return {
      found: true,
      outOfSeats: false,
      seatsLeft: updated?.seatsLeft ?? parsedSeats + delta,
    };
  }

  const nextSeats = Math.max(0, parsedSeats + delta);
  const updated = await courseCollection.findOneAndUpdate(
    { _id: courseObjectId },
    { $set: { seatsLeft: nextSeats } },
    { returnDocument: "after" }
  );
  return {
    found: true,
    outOfSeats: false,
    seatsLeft: updated?.seatsLeft ?? nextSeats,
  };
}

// --------------------------------- Add Course -----------------------------------
app.post(
  "/courses",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const data = { ...(req.body ?? {}) };
      if (
        data.seatsLeft !== undefined &&
        data.seatsLeft !== null &&
        data.seatsLeft !== ""
      ) {
        const parsedSeats = Number(data.seatsLeft);
        if (Number.isFinite(parsedSeats)) {
          data.seatsLeft = Math.max(0, parsedSeats);
        }
      }
      const result = await courseCollection.insertOne(data);
      res.status(201).send(result);
    } catch (err) {
      console.error("Error adding course:", err);
      res.status(500).send({ message: "Failed to add course" });
    }
  }
);

// --------------------------------- Update Course by ID ---------------------------------
app.put(
  "/courses/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid course ID" });
      }

      // Never allow the client to overwrite _id
      const { _id, ...updates } = req.body ?? {};
      if (
        updates.seatsLeft !== undefined &&
        updates.seatsLeft !== null &&
        updates.seatsLeft !== ""
      ) {
        const parsedSeats = Number(updates.seatsLeft);
        if (Number.isFinite(parsedSeats)) {
          updates.seatsLeft = Math.max(0, parsedSeats);
        }
      }

      const result = await courseCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: updates },
        { returnDocument: "after" }
      );

      if (!result) {
        return res.status(404).send({ message: "Course not found" });
      }

      res.send(result);
    } catch (err) {
      console.error("Error updating course:", err);
      res.status(500).send({ message: "Failed to update course" });
    }
  }
);

// -------------------------- Delete Course by ID ---------------------------------
app.delete(
  "/courses/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid course ID" });
      }

      const query = { _id: new ObjectId(id) };
      const result = await courseCollection.deleteOne(query);

      if (result.deletedCount === 0) {
        return res.status(404).send({ message: "Course not found" });
      }

      res.send({
        deletedCount: result.deletedCount,
        acknowledged: result.acknowledged,
      });
    } catch (err) {
      console.error("Error deleting course:", err);
      res.status(500).send({ message: "Failed to delete course" });
    }
  }
);

// -------------------------- Course Applications ---------------------------------
function buildStudentIdentityFilter(user) {
  const filters = [];
  if (user?.email) {
    filters.push({ email: user.email });
  }
  if (user?.studentId) {
    filters.push({ studentId: user.studentId });
  }
  if (filters.length === 0) return { _id: null };
  return filters.length === 1 ? filters[0] : { $or: filters };
}

app.get("/course-application", verifyToken, async (req, res) => {
  try {
    const query =
      req.user.role === "admin" || req.user.role === "moderator"
        ? {}
        : buildStudentIdentityFilter(req.user);

    const applications = await courseApplication.find(query).toArray();
    res.send(applications);
  } catch (err) {
    console.error("Error fetching course applications:", err);
    res.status(500).send({ message: "Failed to fetch course applications" });
  }
});

app.post("/course-application", verifyToken, async (req, res) => {
  try {
    const data = req.body ?? {};
    const courseId = extractCourseId(data?.courseId);
    const finalEmail =
      req.user.email || String(data?.email || "").trim().toLowerCase();
    const finalStudentId = String(
      data?.studentId || req.user.studentId || ""
    ).trim();

    if (ObjectId.isValid(courseId)) {
      const course = await courseCollection.findOne({ _id: new ObjectId(courseId) });
      if (
        course &&
        course.seatsLeft !== undefined &&
        course.seatsLeft !== null &&
        course.seatsLeft !== "" &&
        Number.isFinite(Number(course.seatsLeft)) &&
        Number(course.seatsLeft) <= 0
      ) {
        return res.status(400).send({ message: "No seats left for this course" });
      }
    }

    const identityFilter = buildStudentIdentityFilter({
      email: finalEmail,
      studentId: finalStudentId,
    });
    const dupQuery = { $and: [{ courseId }, identityFilter] };
    const [existingApp, existingEnrolled] = await Promise.all([
      courseApplication.findOne(dupQuery, { projection: { _id: 1 } }),
      selectedStudent.findOne(dupQuery, { projection: { _id: 1 } }),
    ]);

    if (existingApp || existingEnrolled) {
      return res
        .status(409)
        .send({ message: "You have already applied for this course." });
    }

    const applicationDoc = {
      ...data,
      courseId,
      email: finalEmail,
      studentId: finalStudentId,
      status: data?.status || "pending",
      appliedAt: new Date(),
    };
    const result = await courseApplication.insertOne(applicationDoc);
    res.status(201).send(result);
  } catch (err) {
    console.error("Error saving course application:", err);
    res.status(500).send({ message: "Failed to submit course application" });
  }
});

// ------------------------- Delete Course Application -------------------------
app.delete(
  "/course-application/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid application ID" });
      }

      const result = await courseApplication.deleteOne({
        _id: new ObjectId(id),
      });

      if (result.deletedCount === 0) {
        return res.status(404).send({ message: "Application not found" });
      }

      res.send({
        deletedCount: result.deletedCount,
        acknowledged: result.acknowledged,
      });
    } catch (err) {
      console.error("Error deleting application:", err);
      res.status(500).send({ message: "Failed to delete application" });
    }
  }
);

// -------------------------- Selected Students (Approved) --------------------------
app.get("/selected-students", verifyToken, async (req, res) => {
  try {
    const query =
      req.user.role === "admin" || req.user.role === "moderator"
        ? {}
        : buildStudentIdentityFilter(req.user);

    const students = await selectedStudent
      .find(query)
      .sort({ selectedAt: -1 })
      .toArray();
    res.send(students);
  } catch (err) {
    console.error("Error fetching selected students:", err);
    res.status(500).send({ message: "Failed to fetch selected students" });
  }
});

app.get(
  "/selected-students/course/:courseId",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { courseId } = req.params;
      const filters = [{ courseId }];
      if (ObjectId.isValid(courseId)) {
        filters.push({ courseId: new ObjectId(courseId) });
      }

      const students = await selectedStudent
        .find(filters.length > 1 ? { $or: filters } : filters[0])
        .sort({ selectedAt: -1 })
        .toArray();

      res.send(students);
    } catch (err) {
      console.error("Error fetching course enrolled students:", err);
      res.status(500).send({ message: "Failed to fetch enrolled students" });
    }
  }
);

app.post(
  "/selected-students",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    let seatDecrementedForCourseId = null;

    try {
      const data = req.body;

      if (!data || Object.keys(data).length === 0) {
        return res.status(400).send({ message: "Student data is required" });
      }

      const { _id, ...studentData } = data;
      const courseId = extractCourseId(studentData.courseId);

      let seatUpdate = { found: false, outOfSeats: false, seatsLeft: null };
      if (courseId) {
        seatUpdate = await adjustCourseSeats(courseId, -1);
        if (seatUpdate.outOfSeats) {
          return res
            .status(400)
            .send({ message: "No seats left for this course" });
        }
        if (seatUpdate.found && seatUpdate.seatsLeft !== null) {
          seatDecrementedForCourseId = courseId;
        }
      }

      const approvedDoc = {
        ...studentData,
        originalApplicationId: studentData.originalApplicationId || _id || null,
        status: "approved",
        selectedAt: new Date(),
      };

      const result = await selectedStudent.insertOne(approvedDoc);

      res.status(201).send({
        insertedId: result.insertedId,
        acknowledged: result.acknowledged,
        seatsLeft: seatUpdate.seatsLeft,
      });
    } catch (err) {
      if (seatDecrementedForCourseId) {
        try {
          await adjustCourseSeats(seatDecrementedForCourseId, 1);
        } catch (rollbackErr) {
          console.error("Failed to rollback course seat count:", rollbackErr);
        }
      }
      console.error("Error saving selected student:", err);
      res.status(500).send({ message: "Failed to save selected student" });
    }
  }
);

app.delete(
  "/selected-students/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid selected student ID" });
      }

      const deletedStudent = await selectedStudent.findOneAndDelete({
        _id: new ObjectId(id),
      });

      if (!deletedStudent) {
        return res.status(404).send({ message: "Enrolled student not found" });
      }

      const seatUpdate = await adjustCourseSeats(deletedStudent.courseId, 1);

      res.send({
        deletedCount: 1,
        acknowledged: true,
        seatsLeft: seatUpdate.seatsLeft,
      });
    } catch (err) {
      console.error("Error deleting selected student:", err);
      res.status(500).send({ message: "Failed to remove enrolled student" });
    }
  }
);

// -------------------------- Completed Courses -----------------------------------
app.get("/completed-courses", async (req, res) => {
  try {
    const completed = await completedCourseCollection
      .find()
      .sort({ completedAt: -1 })
      .toArray();
    res.send(completed);
  } catch (err) {
    console.error("Error fetching completed courses:", err);
    res.status(500).send({ message: "Failed to fetch completed courses" });
  }
});

app.post(
  "/completed-courses",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const course = req.body;

      if (!course || Object.keys(course).length === 0) {
        return res.status(400).send({ message: "Course data is required" });
      }

      const { _id, ...courseData } = course;
      const completedDoc = {
        ...courseData,
        originalCourseId: courseData.originalCourseId || _id || null,
        status: "completed",
        completedAt: new Date(),
      };

      const result = await completedCourseCollection.insertOne(completedDoc);

      res.status(201).send({
        insertedId: result.insertedId,
        acknowledged: result.acknowledged,
      });
    } catch (err) {
      console.error("Error adding completed course:", err);
      res.status(500).send({ message: "Failed to add completed course" });
    }
  }
);

// --------------------------------------Get Events Data--------------------------------------
app.get("/events", async (req, res) => {
  try {
    const events = await eventsCollection.find().sort({ _id: -1 }).toArray();
    res.send(events);
  } catch (err) {
    console.error("Error fetching events:", err);
    res.status(500).send({ message: "Failed to fetch events" });
  }
});

// --------------------------------------Add Event--------------------------------------
app.post(
  "/events",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const data = { ...(req.body ?? {}), createdAt: new Date() };
      const result = await eventsCollection.insertOne(data);
      res.status(201).send(result);
    } catch (err) {
      console.error("Error adding event:", err);
      res.status(500).send({ message: "Failed to add event" });
    }
  }
);

// --------------------------------------Update Event by ID--------------------------------------
app.put(
  "/events/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid event ID" });
      }

      // Never allow the client to overwrite _id
      const { _id, ...updates } = req.body;

      const result = await eventsCollection.findOneAndUpdate(
        { _id: new ObjectId(id) },
        { $set: updates },
        { returnDocument: "after" }
      );

      if (!result) {
        return res.status(404).send({ message: "Event not found" });
      }

      res.send(result);
    } catch (err) {
      console.error("Error updating event:", err);
      res.status(500).send({ message: "Failed to update event" });
    }
  }
);

// --------------------------------------Delete Event by ID--------------------------------------
app.delete(
  "/events/:id",
  verifyToken,
  requireRole("moderator", "admin"),
  async (req, res) => {
    try {
      const { id } = req.params;

      if (!ObjectId.isValid(id)) {
        return res.status(400).send({ message: "Invalid event ID" });
      }

      const query = { _id: new ObjectId(id) };
      const result = await eventsCollection.deleteOne(query);

      if (result.deletedCount === 0) {
        return res.status(404).send({ message: "Event not found" });
      }

      res.send({
        deletedCount: result.deletedCount,
        acknowledged: result.acknowledged,
      });
    } catch (err) {
      console.error("Error deleting event:", err);
      res.status(500).send({ message: "Failed to delete event" });
    }
  }
);

// -----------------------------------Assignments API-----------------------------------
app.get("/assignments", verifyToken, async (req, res) => {
  try {
    const { courseId, studentId, email, status, type } = req.query ?? {};
    const filter = {};

    if (courseId) filter.courseId = String(courseId);
    if (studentId) filter.studentId = String(studentId);
    if (email) filter.email = String(email).trim().toLowerCase();
    if (req.user.role === "student") {
      filter.email = req.user.email;
    }
    if (status) filter.status = String(status);
    if (type) filter.type = String(type);

    const assignments = await assignmentCollection
      .find(filter)
      .sort({ _id: -1 })
      .toArray();
    res.send(assignments);
  } catch (err) {
    console.error("Error fetching assignments:", err);
    res.status(500).send({ message: "Failed to fetch assignments" });
  }
});

app.post("/assignments", verifyToken, async (req, res) => {
  try {
    const data = req.body;
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send({ message: "Assignment data is required" });
    }

    const assignmentDoc = {
      ...data,
      email:
        req.user.email ||
        (data.email ? String(data.email).trim().toLowerCase() : ""),
      studentId: data.studentId || req.user.studentId || "",
      status: data.status || "pending",
      createdAt: new Date(),
    };

    const result = await assignmentCollection.insertOne(assignmentDoc);
    res.status(201).send(result);
  } catch (err) {
    console.error("Error adding assignment:", err);
    res.status(500).send({ message: "Failed to add assignment" });
  }
});

app.put("/assignments/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid assignment ID" });
    }

    const existing = await assignmentCollection.findOne({
      _id: new ObjectId(id),
    });
    if (!existing) {
      return res.status(404).send({ message: "Assignment not found" });
    }
    if (!isOwnerOrStaff(req, existing)) {
      return res.status(403).send({ message: "Forbidden" });
    }

    const { _id, ...updates } = req.body ?? {};
    if (updates.email) {
      updates.email = String(updates.email).trim().toLowerCase();
    }

    const result = await assignmentCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: { ...updates, updatedAt: new Date() } },
      { returnDocument: "after" }
    );

    res.send(result);
  } catch (err) {
    console.error("Error updating assignment:", err);
    res.status(500).send({ message: "Failed to update assignment" });
  }
});

app.delete("/assignments/:id", verifyToken, async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid assignment ID" });
    }

    const existing = await assignmentCollection.findOne({
      _id: new ObjectId(id),
    });
    if (!existing) {
      return res.status(404).send({ message: "Assignment not found" });
    }
    if (!isOwnerOrStaff(req, existing)) {
      return res.status(403).send({ message: "Forbidden" });
    }

    const result = await assignmentCollection.deleteOne({
      _id: new ObjectId(id),
    });

    res.send({
      deletedCount: result.deletedCount,
      acknowledged: result.acknowledged,
    });
  } catch (err) {
    console.error("Error deleting assignment:", err);
    res.status(500).send({ message: "Failed to delete assignment" });
  }
});

if (!process.env.VERCEL) {
  app.listen(port, () => {
    console.log(`Server is running on ${port}`);
  });
}

export default app;