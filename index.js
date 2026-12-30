import express from "express";
import cors from "cors";
import { MongoClient, ObjectId } from "mongodb";
import "dotenv/config";

const port = process.env.PORT || 5000;
const app = express();

app.use(cors());
app.use(express.json({ limit: "5mb" }));

const dbUser = process.env.DB_USER;
const dbPass = process.env.DB_PASS;

if (!dbUser || !dbPass) {
  throw new Error("DB_USER or DB_PASS is missing in environment variables");
}

const uri = `mongodb://${dbUser}:${dbPass}@ac-smszafa-shard-00-00.otfxitj.mongodb.net:27017,ac-smszafa-shard-00-01.otfxitj.mongodb.net:27017,ac-smszafa-shard-00-02.otfxitj.mongodb.net:27017/?ssl=true&replicaSet=atlas-6hz4wp-shard-0&authSource=admin`;

const client = new MongoClient(uri);

export async function connectToMongoDB() {
  try {
    await client.connect();
    console.log("You successfully connected to MongoDB!");
    return client;
  } catch (err) {
    console.error("Failed to connect to MongoDB:", err);
    throw err;
  }
}

const mongodbConnect = await connectToMongoDB();
const db = mongodbConnect.db("ict-management");
const courseCollection = db.collection("courses");
const allUserCollection = db.collection("user");
const courseApplication = db.collection("courseApplication");
const completedCourseCollection = db.collection("completedCourse");
const selectedStudent = db.collection("selectedStudent");
const eventsCollection = db.collection("events");
const projectCollection = db.collection("projects");
const galleryCollection = db.collection("gallery");
const assignmentCollection = db.collection("assignments");

app.get("/", (req, res) => {
  res.send({ message: "API is running" });
});

// --------------------------------- All User -------------------------------------
app.get("/users", async (req, res) => {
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
});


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

app.post("/gallery", async (req, res) => {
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
});

app.put("/gallery/:id", async (req, res) => {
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
});

app.delete("/gallery/:id", async (req, res) => {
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
});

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

app.post("/projects", async (req, res) => {
  try {
    const data = req.body;
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send({ message: "Project data is required" });
    }
    const result = await projectCollection.insertOne({
      ...data,
      createdAt: new Date(),
    });
    res.status(201).send(result);
  } catch (err) {
    console.error("Error adding project:", err);
    res.status(500).send({ message: "Failed to add project" });
  }
});

app.put("/projects/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid project ID" });
    }

    // Never allow the client to overwrite _id
    const { _id, ...updates } = req.body ?? {};

    const result = await projectCollection.findOneAndUpdate(
      { _id: new ObjectId(id) },
      { $set: updates },
      { returnDocument: "after" }
    );

    if (!result) {
      return res.status(404).send({ message: "Project not found" });
    }

    res.send(result);
  } catch (err) {
    console.error("Error updating project:", err);
    res.status(500).send({ message: "Failed to update project" });
  }
});

app.delete("/projects/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid project ID" });
    }

    const result = await projectCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).send({ message: "Project not found" });
    }

    res.send({
      deletedCount: result.deletedCount,
      acknowledged: result.acknowledged,
    });
  } catch (err) {
    console.error("Error deleting project:", err);
    res.status(500).send({ message: "Failed to delete project" });
  }
});

// --------------------------------- Update User Role ---------------------------------
const ALLOWED_USER_ROLES = new Set(["student", "mentor", "admin"]);

app.put("/users/:id", async (req, res) => {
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
});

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
app.post("/courses", async (req, res) => {
  try {
    const data = { ...(req.body ?? {}) };
    if (data.seatsLeft !== undefined && data.seatsLeft !== null && data.seatsLeft !== "") {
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
});

// --------------------------------- Update Course by ID ---------------------------------
app.put("/courses/:id", async (req, res) => {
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
});

// -------------------------- Delete Course by ID ---------------------------------
app.delete("/courses/:id", async (req, res) => {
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
});

// -------------------------- Course Applications ---------------------------------
app.get("/course-application", async (req, res) => {
  try {
    const applications = await courseApplication.find().toArray();
    res.send(applications);
  } catch (err) {
    console.error("Error fetching course applications:", err);
    res.status(500).send({ message: "Failed to fetch course applications" });
  }
});

app.post("/course-application", async (req, res) => {
  try {
    const data = req.body;
    const courseId = extractCourseId(data?.courseId);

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

    const applicationDoc = {
      ...data,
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
app.delete("/course-application/:id", async (req, res) => {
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
});

// -------------------------- Selected Students (Approved) --------------------------
app.get("/selected-students", async (req, res) => {
  try {
    const students = await selectedStudent
      .find()
      .sort({ selectedAt: -1 })
      .toArray();
    res.send(students);
  } catch (err) {
    console.error("Error fetching selected students:", err);
    res.status(500).send({ message: "Failed to fetch selected students" });
  }
});

app.get("/selected-students/course/:courseId", async (req, res) => {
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
});

app.post("/selected-students", async (req, res) => {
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
});

app.delete("/selected-students/:id", async (req, res) => {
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
});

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


app.post("/completed-courses", async (req, res) => {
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
});

// --------------------------------------Get Events Data--------------------------------------
app.get("/events", async (req, res) => {
  try {
    const events = await eventsCollection.find().toArray();
    res.send(events);
  } catch (err) {
    console.error("Error fetching events:", err);
    res.status(500).send({ message: "Failed to fetch events" });
  }
});

// --------------------------------------Add Event--------------------------------------
app.post("/events", async (req, res) => {
  try {
    const data = req.body;
    const result = await eventsCollection.insertOne(data);
    res.status(201).send(result);
  } catch (err) {
    console.error("Error adding event:", err);
    res.status(500).send({ message: "Failed to add event" });
  }
});

// --------------------------------------Update Event by ID--------------------------------------
app.put("/events/:id", async (req, res) => {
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
});

// --------------------------------------Delete Event by ID--------------------------------------
app.delete("/events/:id", async (req, res) => {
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
});

// -----------------------------------Assignments API-----------------------------------
app.get("/assignments", async (req, res) => {
  try {
    const { courseId, studentId, email, status, type } = req.query ?? {};
    const filter = {};

    if (courseId) filter.courseId = String(courseId);
    if (studentId) filter.studentId = String(studentId);
    if (email) filter.email = String(email).trim().toLowerCase();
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

app.post("/assignments", async (req, res) => {
  try {
    const data = req.body;
    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send({ message: "Assignment data is required" });
    }

    const assignmentDoc = {
      ...data,
      ...(data.email ? { email: String(data.email).trim().toLowerCase() } : {}),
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

app.put("/assignments/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid assignment ID" });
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

    if (!result) {
      return res.status(404).send({ message: "Assignment not found" });
    }

    res.send(result);
  } catch (err) {
    console.error("Error updating assignment:", err);
    res.status(500).send({ message: "Failed to update assignment" });
  }
});

app.delete("/assignments/:id", async (req, res) => {
  try {
    const { id } = req.params;

    if (!ObjectId.isValid(id)) {
      return res.status(400).send({ message: "Invalid assignment ID" });
    }

    const result = await assignmentCollection.deleteOne({
      _id: new ObjectId(id),
    });

    if (result.deletedCount === 0) {
      return res.status(404).send({ message: "Assignment not found" });
    }

    res.send({
      deletedCount: result.deletedCount,
      acknowledged: result.acknowledged,
    });
  } catch (err) {
    console.error("Error deleting assignment:", err);
    res.status(500).send({ message: "Failed to delete assignment" });
  }
});

app.listen(port, () => {
  console.log(`Server is running on ${port}`);
});