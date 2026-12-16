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

// --------------------------------- Add Course -----------------------------------
app.post("/courses", async (req, res) => {
  try {
    const data = req.body;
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
    const { _id, ...updates } = req.body;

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

app.post("/selected-students", async (req, res) => {
  try {
    const data = req.body;

    if (!data || Object.keys(data).length === 0) {
      return res.status(400).send({ message: "Student data is required" });
    }

    const { _id, ...studentData } = data;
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
    });
  } catch (err) {
    console.error("Error saving selected student:", err);
    res.status(500).send({ message: "Failed to save selected student" });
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

app.listen(port, () => {
  console.log(`Server is running on ${port}`);
});