import unittest
import json
import os
import shutil
from app import app, SEATS_FILE, DOCX_FILE, ERP_USERS_TMP_FILE, ERP_TEACHERS_TMP_FILE, ERP_STUDENTS_TMP_FILE, ERP_ATTENDANCE_TMP_FILE, ERP_FEES_TMP_FILE, ERP_EXAMS_TMP_FILE

class TestBackend(unittest.TestCase):
    def setUp(self):
        # Set up test client
        self.app = app.test_client()
        self.app.testing = True
        
        # Backup seats.json if it exists
        self.seats_backup = None
        if os.path.exists(SEATS_FILE):
            with open(SEATS_FILE, "r") as f:
                self.seats_backup = f.read()

        # Backup erp tmp files if they exist
        self.erp_users_backup = None
        if os.path.exists(ERP_USERS_TMP_FILE):
            with open(ERP_USERS_TMP_FILE, "r") as f:
                self.erp_users_backup = f.read()
            os.remove(ERP_USERS_TMP_FILE)

        self.erp_teachers_backup = None
        if os.path.exists(ERP_TEACHERS_TMP_FILE):
            with open(ERP_TEACHERS_TMP_FILE, "r") as f:
                self.erp_teachers_backup = f.read()
            os.remove(ERP_TEACHERS_TMP_FILE)

        self.erp_students_backup = None
        if os.path.exists(ERP_STUDENTS_TMP_FILE):
            with open(ERP_STUDENTS_TMP_FILE, "r") as f:
                self.erp_students_backup = f.read()
            os.remove(ERP_STUDENTS_TMP_FILE)

        self.erp_attendance_backup = None
        if os.path.exists(ERP_ATTENDANCE_TMP_FILE):
            with open(ERP_ATTENDANCE_TMP_FILE, "r") as f:
                self.erp_attendance_backup = f.read()
            os.remove(ERP_ATTENDANCE_TMP_FILE)

        self.erp_fees_backup = None
        if os.path.exists(ERP_FEES_TMP_FILE):
            with open(ERP_FEES_TMP_FILE, "r") as f:
                self.erp_fees_backup = f.read()
            os.remove(ERP_FEES_TMP_FILE)

        self.erp_exams_backup = None
        if os.path.exists(ERP_EXAMS_TMP_FILE):
            with open(ERP_EXAMS_TMP_FILE, "r") as f:
                self.erp_exams_backup = f.read()
            os.remove(ERP_EXAMS_TMP_FILE)

        # Backup Admissions_2026.docx if it exists
        self.docx_backup = False

        if os.path.exists(DOCX_FILE):
            self.docx_backup = True
            os.rename(DOCX_FILE, DOCX_FILE + ".bak")

        # Initialize clean seats.json for tests
        initial_seats = {
            "Nursery": 30, "LKG": 30, "UKG": 30,
            "Class 1": 30, "Class 2": 30, "Class 3": 30,
            "Class 4": 30, "Class 5": 30, "Class 6": 30,
            "Class 7": 30, "Class 8": 30, "Class 9": 30,
            "Class 10": 30
        }
        with open(SEATS_FILE, "w") as f:
            json.dump(initial_seats, f)

    def tearDown(self):
        # Restore backups
        if self.seats_backup:
            with open(SEATS_FILE, "w") as f:
                f.write(self.seats_backup)
        elif os.path.exists(SEATS_FILE):
            os.remove(SEATS_FILE)

        if self.erp_users_backup is not None:
            with open(ERP_USERS_TMP_FILE, "w") as f:
                f.write(self.erp_users_backup)
        elif os.path.exists(ERP_USERS_TMP_FILE):
            os.remove(ERP_USERS_TMP_FILE)

        if self.erp_teachers_backup is not None:
            with open(ERP_TEACHERS_TMP_FILE, "w") as f:
                f.write(self.erp_teachers_backup)
        elif os.path.exists(ERP_TEACHERS_TMP_FILE):
            os.remove(ERP_TEACHERS_TMP_FILE)

        if self.erp_students_backup is not None:
            with open(ERP_STUDENTS_TMP_FILE, "w") as f:
                f.write(self.erp_students_backup)
        elif os.path.exists(ERP_STUDENTS_TMP_FILE):
            os.remove(ERP_STUDENTS_TMP_FILE)

        if self.erp_attendance_backup is not None:
            with open(ERP_ATTENDANCE_TMP_FILE, "w") as f:
                f.write(self.erp_attendance_backup)
        elif os.path.exists(ERP_ATTENDANCE_TMP_FILE):
            os.remove(ERP_ATTENDANCE_TMP_FILE)

        if self.erp_fees_backup is not None:
            with open(ERP_FEES_TMP_FILE, "w") as f:
                f.write(self.erp_fees_backup)
        elif os.path.exists(ERP_FEES_TMP_FILE):
            os.remove(ERP_FEES_TMP_FILE)

        if self.erp_exams_backup is not None:
            with open(ERP_EXAMS_TMP_FILE, "w") as f:
                f.write(self.erp_exams_backup)
        elif os.path.exists(ERP_EXAMS_TMP_FILE):
            os.remove(ERP_EXAMS_TMP_FILE)

        if os.path.exists(DOCX_FILE):
            os.remove(DOCX_FILE)
            
        if self.docx_backup:
            os.rename(DOCX_FILE + ".bak", DOCX_FILE)

    def test_get_seats(self):
        response = self.app.get("/api/seats")
        self.assertEqual(response.status_code, 200)
        data = json.loads(response.data)
        self.assertEqual(data["Nursery"], 30)
        self.assertEqual(data["Class 10"], 30)

    def test_submit_admission_validation(self):
        # Missing required field
        payload = {
            "studentName": "John Doe",
            "parentName": "Jane Doe",
            "parentPhone": "" # Empty phone
        }
        response = self.app.post("/api/submit-admission", 
                                 data=json.dumps(payload),
                                 content_type="application/json")
        self.assertEqual(response.status_code, 400)

    def test_submit_admission_success(self):
        payload = {
            "studentName": "John Doe",
            "parentName": "Jane Doe",
            "parentPhone": "9876543210",
            "className": "Class 5",
            "email": "john.doe@example.com",
            "address": "123 Main St, Madanapalle"
        }
        response = self.app.post("/api/submit-admission", 
                                 data=json.dumps(payload),
                                 content_type="application/json")
        self.assertEqual(response.status_code, 200)
        data = json.loads(response.data)
        self.assertTrue(data["success"])
        self.assertEqual(data["seats"]["Class 5"], 29) # Decremented by 1
        
        # Verify DOCX file was created
        self.assertTrue(os.path.exists(DOCX_FILE))

    def test_update_seats_unauthorized(self):
        payload = {
            "className": "Class 5",
            "seats": 15
        }
        # Testing with no password
        response = self.app.post("/api/admin/update-seats", 
                                 data=json.dumps(payload),
                                 content_type="application/json")
        self.assertEqual(response.status_code, 401)

    def test_update_seats_authorized(self):
        payload = {
            "className": "Class 8",
            "seats": 25
        }
        # Testing with headers password check
        response = self.app.post("/api/admin/update-seats", 
                                 data=json.dumps(payload),
                                 headers={"X-Admin-Password": "Admin@VBHS2026"},
                                 content_type="application/json")
        self.assertEqual(response.status_code, 200)
        data = json.loads(response.data)
        self.assertTrue(data["success"])
        self.assertEqual(data["seats"]["Class 8"], 25)

    def test_erp_real_staff_directory_bulk_csv_and_parent_login(self):
        import app as app_module
        orig_pw = app_module.ADMIN_PASSWORD
        orig_seeded = app_module._erp_seeded_done
        app_module.ADMIN_PASSWORD = "Admin@VBHS2026"
        app_module._erp_seeded_done = False
        try:
            # 1. Principal login via ADMIN_PASSWORD
            staff_res = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "staff",
                    "username": "principal",
                    "password": "Admin@VBHS2026",
                }),
                content_type="application/json",
            )
            self.assertEqual(staff_res.status_code, 200)
            staff_token = json.loads(staff_res.data)["token"]

            # 2. Directory starts empty (0 dummy students) & /api/erp/staff endpoint is removed
            empty_res = self.app.get("/api/erp/students", headers={"X-ERP-Token": staff_token})
            self.assertEqual(empty_res.status_code, 200)
            self.assertEqual(len(json.loads(empty_res.data)["students"]), 0)

            removed_staff = self.app.get("/api/erp/staff", headers={"X-ERP-Token": staff_token})
            self.assertEqual(removed_staff.status_code, 404)

            # 3. Principal creates teacher1 in erp_teachers & teacher1 logs in
            create_t = self.app.post(
                "/api/erp/teachers",
                data=json.dumps({
                    "username": "teacher1",
                    "password": "vbhs@teacher1",
                    "name": "Class Teacher",
                    "title": "Class Teacher",
                    "assignedGrade": "Class 9",
                    "assignedSection": "D",
                }),
                headers={"X-ERP-Token": staff_token},
                content_type="application/json",
            )
            self.assertEqual(create_t.status_code, 201)

            t_login = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "staff",
                    "username": "teacher1",
                    "password": "vbhs@teacher1",
                }),
                content_type="application/json",
            )
            self.assertEqual(t_login.status_code, 200)
            t_data = json.loads(t_login.data)
            self.assertEqual(t_data["user"]["assignedGrade"], "Class 9")
            self.assertEqual(t_data["user"]["assignedSection"], "D")
            teacher_token = t_data["token"]

            # Teachers cannot list or create teacher logins
            self.assertEqual(
                self.app.get("/api/erp/teachers", headers={"X-ERP-Token": teacher_token}).status_code,
                403,
            )

            # Principal ERP token authorizes admin website settings endpoints without X-Admin-Password
            admin_msgs = self.app.get("/api/admin/messages", headers={"X-ERP-Token": staff_token})
            self.assertEqual(admin_msgs.status_code, 200)

            admin_cfg = self.app.get("/api/admin/settings", headers={"X-ERP-Token": staff_token})
            self.assertEqual(admin_cfg.status_code, 200)

            # Teacher ERP token cannot access admin website settings endpoints
            teacher_admin = self.app.get("/api/admin/messages", headers={"X-ERP-Token": teacher_token})
            self.assertEqual(teacher_admin.status_code, 401)

            # Teacher ERP token can post & delete notices
            post_notice = self.app.post(
                "/api/notices",
                data=json.dumps({
                    "title": "Unit Test Circular",
                    "description": "Class 9D test circular",
                    "category": "CIRCULAR",
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(post_notice.status_code, 201)
            created_notice_id = json.loads(post_notice.data)["notice"]["id"]
            del_notice = self.app.delete(
                f"/api/notices/{created_notice_id}",
                headers={"X-ERP-Token": staff_token},
            )
            self.assertEqual(del_notice.status_code, 200)

            # 4. Bulk CSV import creates real student
            bulk_res = self.app.post(
                "/api/erp/students/bulk",
                data=json.dumps({
                    "students": [
                        {
                            "admissionNo": "VBHS-9001",
                            "studentName": "Aarav Sharma",
                            "birthDate": "2014-06-15",
                            "grade": "6",
                            "section": "b",
                            "stream": "IIT_FOUNDATION",
                            "guardianName": "Rajesh Sharma",
                            "phone": "9876543210",
                        }
                    ]
                }),
                headers={"X-ERP-Token": staff_token},
                content_type="application/json",
            )
            self.assertEqual(bulk_res.status_code, 200)
            self.assertEqual(json.loads(bulk_res.data)["imported"], 1)

            # 5. Parent login rejects wrong DOB and succeeds with matching Admission No + DOB
            bad_parent = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "parent",
                    "admissionNo": "VBHS-9001",
                    "birthDate": "2014-01-01",
                }),
                content_type="application/json",
            )
            self.assertEqual(bad_parent.status_code, 401)

            ok_parent = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "parent",
                    "admissionNo": "vbhs-9001",
                    "birthDate": "15/06/2014",
                }),
                content_type="application/json",
            )
            self.assertEqual(ok_parent.status_code, 200)
            parent_data = json.loads(ok_parent.data)
            self.assertEqual(parent_data["user"]["role"], "parent")
            parent_token = parent_data["token"]

            # 6. Phase 2 Daily Attendance: starts at 0, Sunday & Holiday detection, roll call & holiday exclusion
            empty_stu_att = self.app.get(
                "/api/erp/attendance/student/VBHS-9001?month=2026-12",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(empty_stu_att.status_code, 200)
            self.assertEqual(json.loads(empty_stu_att.data)["academicYear"]["workingDays"], 0)

            forbidden_stu_att = self.app.get(
                "/api/erp/attendance/student/VBHS-9999?month=2026-12",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(forbidden_stu_att.status_code, 403)

            # Sunday 2026-12-13 defaults to Holiday
            sun_get = self.app.get(
                "/api/erp/attendance?grade=Class%206&section=B&date=2026-12-13",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(sun_get.status_code, 200)
            sun_data = json.loads(sun_get.data)
            self.assertEqual(sun_data["dayType"], "holiday")
            self.assertTrue(sun_data["isDefaultSunday"])
            self.assertEqual(sun_data["holidayReason"], "Sunday")

            # Weekday 2026-12-14 defaults to Working Day & includes student phone
            mon_get = self.app.get(
                "/api/erp/attendance?grade=Class%206&section=B&date=2026-12-14",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(mon_get.status_code, 200)
            mon_data = json.loads(mon_get.data)
            self.assertEqual(mon_data["dayType"], "working")
            self.assertFalse(mon_data["isDefaultSunday"])
            self.assertFalse(mon_data["alreadyMarked"])
            self.assertFalse(mon_data["lockedForTeacher"])
            self.assertEqual(mon_data["students"][0]["status"], "Present")
            self.assertEqual(mon_data["students"][0]["phone"], "9876543210")

            # "Late" status is rejected
            bad_late = self.app.post(
                "/api/erp/attendance",
                data=json.dumps({
                    "grade": "Class 6",
                    "section": "B",
                    "date": "2026-12-12",
                    "dayType": "working",
                    "records": {"VBHS-9001": "Late"},
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(bad_late.status_code, 400)

            roll_save_1 = self.app.post(
                "/api/erp/attendance",
                data=json.dumps({
                    "grade": "Class 6",
                    "section": "B",
                    "date": "2026-12-12",
                    "dayType": "working",
                    "records": {"VBHS-9001": "Present"},
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(roll_save_1.status_code, 200)
            self.assertTrue(json.loads(roll_save_1.data)["ok"])

            roll_save_2 = self.app.post(
                "/api/erp/attendance",
                data=json.dumps({
                    "grade": "Class 6",
                    "section": "B",
                    "date": "2026-12-14",
                    "dayType": "working",
                    "records": {"VBHS-9001": "Absent"},
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(roll_save_2.status_code, 200)

            # Once saved, teacher cannot re-edit 2026-12-14 (lockedForTeacher == True), but Principal can
            locked_get = self.app.get(
                "/api/erp/attendance?grade=Class%206&section=B&date=2026-12-14",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertTrue(json.loads(locked_get.data)["lockedForTeacher"])

            teacher_edit_locked = self.app.post(
                "/api/erp/attendance",
                data=json.dumps({
                    "grade": "Class 6",
                    "section": "B",
                    "date": "2026-12-14",
                    "dayType": "working",
                    "records": {"VBHS-9001": "Present"},
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(teacher_edit_locked.status_code, 403)

            principal_edit_locked = self.app.post(
                "/api/erp/attendance",
                data=json.dumps({
                    "grade": "Class 6",
                    "section": "B",
                    "date": "2026-12-14",
                    "dayType": "working",
                    "records": {"VBHS-9001": "Absent"},
                }),
                headers={"X-ERP-Token": staff_token},
                content_type="application/json",
            )
            self.assertEqual(principal_edit_locked.status_code, 200)

            # Principal marks 2026-12-15 as Holiday across all classes
            hol_save = self.app.post(
                "/api/erp/attendance",
                data=json.dumps({
                    "grade": "Class 6",
                    "section": "B",
                    "date": "2026-12-15",
                    "dayType": "holiday",
                    "holidayReason": "Festival Holiday",
                    "applyAllClasses": True,
                }),
                headers={"X-ERP-Token": staff_token},
                content_type="application/json",
            )
            self.assertEqual(hol_save.status_code, 200)
            self.assertEqual(json.loads(hol_save.data)["dayType"], "holiday")

            summary_res = self.app.get(
                "/api/erp/attendance/summary?grade=Class%206&section=B&month=2026-12",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(summary_res.status_code, 200)
            summary_data = json.loads(summary_res.data)
            self.assertEqual(summary_data["workingDays"], 2)
            self.assertEqual(summary_data["holidaysCount"], 1)
            self.assertEqual(summary_data["students"][0]["percentage"], 50.0)

            stu_att = self.app.get(
                "/api/erp/attendance/student/VBHS-9001?month=2026-12",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(stu_att.status_code, 200)
            stu_att_data = json.loads(stu_att.data)
            self.assertEqual(stu_att_data["academicYear"]["workingDays"], 2)
            self.assertEqual(stu_att_data["academicYear"]["holidays"], 1)
            self.assertEqual(stu_att_data["month"]["present"], 1)
            self.assertEqual(stu_att_data["month"]["absent"], 1)
            self.assertEqual(stu_att_data["month"]["holidays"], 1)
            self.assertEqual(stu_att_data["month"]["percentage"], 50.0)
            self.assertEqual(len(stu_att_data["recentLogs"]), 3)
            self.assertEqual(stu_att_data["recentLogs"][0]["status"], "Holiday")

            # 7. Smart Admission ID normalization (VBHS_9001 + MM/DD/YYYY DOB)
            norm_parent = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "parent",
                    "admissionNo": "VBHS_9001",
                    "birthDate": "06/15/2014",
                }),
                content_type="application/json",
            )
            self.assertEqual(norm_parent.status_code, 200)

            # 8. Phase 3 Fee Ledger & Printable Receipts (erp_fees)
            fee_struct = self.app.post(
                "/api/erp/fees/structure",
                data=json.dumps({
                    "admissionNo": "VBHS-9001",
                    "totalFee": 20000,
                    "concession": 2000,
                }),
                headers={"X-ERP-Token": staff_token},
                content_type="application/json",
            )
            self.assertEqual(fee_struct.status_code, 200)
            self.assertEqual(json.loads(fee_struct.data)["updatedCount"], 1)

            # Teacher cannot configure fee structure (403), but can collect fees (201)
            teacher_fee_struct = self.app.post(
                "/api/erp/fees/structure",
                data=json.dumps({"admissionNo": "VBHS-9001", "totalFee": 15000, "concession": 0}),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(teacher_fee_struct.status_code, 403)

            fee_pay = self.app.post(
                "/api/erp/fees/payment",
                data=json.dumps({
                    "admissionNo": "VBHS-9001",
                    "amount": 5000,
                    "feeHead": "Tuition Fee",
                    "paymentMode": "UPI",
                    "date": "2026-12-13",
                    "remarks": "Term 1",
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(fee_pay.status_code, 201)
            pay_data = json.loads(fee_pay.data)
            self.assertTrue(pay_data["payment"]["receiptNo"].startswith("VBHS-RCP-"))
            self.assertEqual(pay_data["ledger"]["balanceDue"], 13000.0)

            stu_fee = self.app.get(
                "/api/erp/fees/student/VBHS-9001",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(stu_fee.status_code, 200)
            self.assertEqual(json.loads(stu_fee.data)["paidAmount"], 5000.0)

            forbidden_fee = self.app.get(
                "/api/erp/fees/student/VBHS-9999",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(forbidden_fee.status_code, 403)

            # 9. Phase 3 LEAP Exam Marks & Subject/Internals Schemes (erp_exams)
            bad_iit_get = self.app.get(
                "/api/erp/exams/marks?examName=FA-1&grade=Class%206&section=B&subject=IIT",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(bad_iit_get.status_code, 400)
            self.assertIn("Class 6 to Class 9 Section D", json.loads(bad_iit_get.data)["error"])

            fa_get = self.app.get(
                "/api/erp/exams/marks?examName=FA-1&grade=Class%206&section=B&subject=Physics",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(fa_get.status_code, 200)
            fa_meta = json.loads(fa_get.data)
            self.assertEqual(fa_meta["maxMarks"], 25.0)
            self.assertFalse(fa_meta["hasInternals"])

            marks_save = self.app.post(
                "/api/erp/exams/marks",
                data=json.dumps({
                    "examName": "FA-1",
                    "grade": "Class 6",
                    "section": "B",
                    "subject": "Mathematics",
                    "entries": [{"admissionNo": "VBHS-9001", "score": 23, "absent": False}],
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(marks_save.status_code, 200)
            self.assertEqual(json.loads(marks_save.data)["savedCount"], 1)

            # SA-1 Physics (40 Exam + 10 Internals = 50)
            bad_phys = self.app.post(
                "/api/erp/exams/marks",
                data=json.dumps({
                    "examName": "SA-1",
                    "grade": "Class 6",
                    "section": "B",
                    "subject": "Physics",
                    "entries": [{"admissionNo": "VBHS-9001", "examScore": 45, "internalScore": 8, "absent": False}],
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(bad_phys.status_code, 400)

            sa_phys = self.app.post(
                "/api/erp/exams/marks",
                data=json.dumps({
                    "examName": "SA-1",
                    "grade": "Class 6",
                    "section": "B",
                    "subject": "Physics",
                    "entries": [{"admissionNo": "VBHS-9001", "examScore": 36, "internalScore": 9, "absent": False}],
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(sa_phys.status_code, 200)

            # SA-1 Telugu (80 Exam + 20 Internals = 100)
            sa_tel = self.app.post(
                "/api/erp/exams/marks",
                data=json.dumps({
                    "examName": "SA-1",
                    "grade": "Class 6",
                    "section": "B",
                    "subject": "Telugu",
                    "entries": [{"admissionNo": "VBHS-9001", "examScore": 74, "internalScore": 18, "absent": False}],
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(sa_tel.status_code, 200)

            # IIT eligible for Class 6 Section D (75 max, no internals)
            sa_iit_d = self.app.get(
                "/api/erp/exams/marks?examName=SA-1&grade=Class%206&section=D&subject=IIT",
                headers={"X-ERP-Token": staff_token},
            )
            self.assertEqual(sa_iit_d.status_code, 200)
            iit_meta = json.loads(sa_iit_d.data)
            self.assertEqual(iit_meta["maxMarks"], 75.0)
            self.assertFalse(iit_meta["hasInternals"])

            prog_res = self.app.get(
                "/api/erp/exams/progress/VBHS-9001",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(prog_res.status_code, 200)
            prog_data = json.loads(prog_res.data)
            self.assertEqual(prog_data["availableExams"], ["FA-1", "SA-1"])
            fa1_card = next(e for e in prog_data["exams"] if e["examName"] == "FA-1")
            self.assertEqual(fa1_card["overallGrade"], "A1")
            sa1_card = next(e for e in prog_data["exams"] if e["examName"] == "SA-1")
            self.assertEqual(sa1_card["totalObtained"], 137.0)
            self.assertEqual(sa1_card["totalMax"], 150.0)
            self.assertEqual(sa1_card["overallGrade"], "A1")
            self.assertEqual(sa1_card["resultStatus"], "PASS")

            forbidden_prog = self.app.get(
                "/api/erp/exams/progress/VBHS-9999",
                headers={"X-ERP-Token": parent_token},
            )
            self.assertEqual(forbidden_prog.status_code, 403)

            # Student-wise all-subjects marks entry & strict examName selection in progress
            stu_marks_get = self.app.get(
                "/api/erp/exams/student-marks?examName=FA-2&grade=Class%206&section=B&admissionNo=VBHS-9001",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(stu_marks_get.status_code, 200)
            stu_marks_data = json.loads(stu_marks_get.data)
            self.assertEqual(len(stu_marks_data["subjects"]), 8)

            stu_marks_save = self.app.post(
                "/api/erp/exams/student-marks",
                data=json.dumps({
                    "examName": "FA-2",
                    "grade": "Class 6",
                    "section": "B",
                    "admissionNo": "VBHS-9001",
                    "entries": [
                        {"subject": "Telugu", "score": 21, "absent": False},
                        {"subject": "Hindi", "score": 22, "absent": False},
                    ],
                }),
                headers={"X-ERP-Token": teacher_token},
                content_type="application/json",
            )
            self.assertEqual(stu_marks_save.status_code, 200)
            self.assertEqual(json.loads(stu_marks_save.data)["savedCount"], 2)

            strict_fa4 = self.app.get(
                "/api/erp/exams/progress/VBHS-9001?examName=FA-4",
                headers={"X-ERP-Token": teacher_token},
            )
            self.assertEqual(strict_fa4.status_code, 200)
            self.assertEqual(json.loads(strict_fa4.data)["selectedExam"], "FA-4")
        finally:
            app_module.ADMIN_PASSWORD = orig_pw
            app_module._erp_seeded_done = orig_seeded

    def test_gallery_memories_moderation(self):
        import app as app_module

        memories_file = os.path.join(app_module.BASE_DIR, "gallery_memories.json")
        memories_backup = None
        if os.path.exists(memories_file):
            with open(memories_file, "r", encoding="utf-8") as f:
                memories_backup = f.read()

        orig_pw = app_module.ADMIN_PASSWORD
        orig_seeded = app_module._erp_seeded_done
        app_module.ADMIN_PASSWORD = "Admin@VBHS2026"
        app_module._erp_seeded_done = False
        try:
            with open(memories_file, "w", encoding="utf-8") as f:
                json.dump([], f)

            staff_res = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "staff",
                    "username": "principal",
                    "password": "Admin@VBHS2026",
                }),
                content_type="application/json",
            )
            self.assertEqual(staff_res.status_code, 200)
            principal_token = json.loads(staff_res.data)["token"]

            self.app.post(
                "/api/erp/teachers",
                data=json.dumps({
                    "username": "teacher1",
                    "password": "vbhs@teacher1",
                    "name": "Class Teacher",
                    "title": "Class Teacher",
                    "assignedGrade": "Class 9",
                    "assignedSection": "D",
                }),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )

            t_res = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "staff",
                    "username": "teacher1",
                    "password": "vbhs@teacher1",
                }),
                content_type="application/json",
            )
            self.assertEqual(t_res.status_code, 200)
            teacher_token = json.loads(t_res.data)["token"]

            # Public visitor submits a gallery memory
            submit_res = self.app.post(
                "/api/memories",
                data=json.dumps({
                    "name": "Ravi Kumar",
                    "relationship": "Alumni 2019",
                    "text": "Unforgettable science fair memories!",
                    "image": "/assets/images/placeholder.jpg",
                }),
                content_type="application/json",
            )
            self.assertEqual(submit_res.status_code, 200)
            mem_id = json.loads(submit_res.data)["memory"]["id"]

            # Unauthenticated and teacher requests cannot moderate
            self.assertEqual(self.app.get("/api/admin/gallery-memories").status_code, 401)
            self.assertEqual(
                self.app.get(
                    "/api/admin/gallery-memories",
                    headers={"X-ERP-Token": teacher_token},
                ).status_code,
                401,
            )

            # Principal sees pending submission
            list_res = self.app.get(
                "/api/admin/gallery-memories",
                headers={"X-ERP-Token": principal_token},
            )
            self.assertEqual(list_res.status_code, 200)
            items = json.loads(list_res.data)
            self.assertEqual(len(items), 1)
            self.assertEqual(items[0]["id"], mem_id)
            self.assertEqual(items[0]["status"], "pending")

            # Not approved yet on public gallery
            approved_before = json.loads(self.app.get("/api/memories/approved").data)
            self.assertEqual(len(approved_before), 0)

            # Principal approves submission
            approve_res = self.app.post(
                "/api/admin/gallery-memories/status",
                data=json.dumps({"id": mem_id, "status": "approved"}),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(approve_res.status_code, 200)

            approved_after = json.loads(self.app.get("/api/memories/approved").data)
            self.assertEqual(len(approved_after), 1)
            self.assertEqual(approved_after[0]["id"], mem_id)

            # Principal hides/rejects submission
            reject_res = self.app.post(
                "/api/admin/gallery-memories/status",
                data=json.dumps({"id": mem_id, "status": "rejected"}),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(reject_res.status_code, 200)
            approved_hidden = json.loads(self.app.get("/api/memories/approved").data)
            self.assertEqual(len(approved_hidden), 0)

            # Principal deletes submission
            del_res = self.app.post(
                "/api/admin/gallery-memories/delete",
                data=json.dumps({"id": mem_id}),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(del_res.status_code, 200)
            items_after_delete = json.loads(
                self.app.get(
                    "/api/admin/gallery-memories",
                    headers={"X-ERP-Token": principal_token},
                ).data
            )
            self.assertEqual(len(items_after_delete), 0)
        finally:
            app_module.ADMIN_PASSWORD = orig_pw
            app_module._erp_seeded_done = orig_seeded
            if memories_backup is not None:
                with open(memories_file, "w", encoding="utf-8") as f:
                    f.write(memories_backup)
            elif os.path.exists(memories_file):
                os.remove(memories_file)

    def test_excel_and_csv_student_import(self):
        import base64
        import app as app_module

        orig_pw = app_module.ADMIN_PASSWORD
        orig_seeded = app_module._erp_seeded_done
        app_module.ADMIN_PASSWORD = "Admin@VBHS2026"
        app_module._erp_seeded_done = False
        try:
            login_res = self.app.post(
                "/api/erp/login",
                data=json.dumps({
                    "loginType": "staff",
                    "username": "principal",
                    "password": "Admin@VBHS2026",
                }),
                content_type="application/json",
            )
            self.assertEqual(login_res.status_code, 200)
            principal_token = json.loads(login_res.data)["token"]

            # 1. Sample XLSX generation & re-import round-trip (2 sample student rows)
            xlsx_res = self.app.get("/api/erp/students/sample-xlsx")
            self.assertEqual(xlsx_res.status_code, 200)
            self.assertTrue(xlsx_res.data[:2] == b"PK")

            import_xlsx = self.app.post(
                "/api/erp/students/import-file",
                data=json.dumps({
                    "fileName": "VBHS_Students_Sample.xlsx",
                    "base64Data": base64.b64encode(xlsx_res.data).decode("ascii"),
                }),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(import_xlsx.status_code, 200)
            self.assertEqual(json.loads(import_xlsx.data)["imported"], 2)

            # 2. CSV import with flexible header aliases
            csv_content = (
                "Admission No,Name,Class,Sec,DOB,Mobile,Parent Name,Stream,Gender,Roll No,Address\n"
                "VBHS-7701,Meera Nair,8,D,2014-08-20,9988776655,Suresh Nair,IIT,Female,05,Madanapalle\n"
            )
            import_csv = self.app.post(
                "/api/erp/students/import-file",
                data=json.dumps({
                    "fileName": "students.csv",
                    "base64Data": base64.b64encode(csv_content.encode("utf-8")).decode("ascii"),
                }),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(import_csv.status_code, 200)
            self.assertEqual(json.loads(import_csv.data)["imported"], 1)

            # 3. Fee receipt edit & delete round-trip
            struct_res = self.app.post(
                "/api/erp/fees/structure",
                data=json.dumps({
                    "applyToClass": False,
                    "admissionNo": "VBHS-2601",
                    "totalFee": 20000,
                    "concession": 1000,
                }),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(struct_res.status_code, 200)

            pay_res = self.app.post(
                "/api/erp/fees/payment",
                data=json.dumps({
                    "admissionNo": "VBHS-2601",
                    "amount": 5000,
                    "feeHead": "Tuition Fee",
                    "paymentMode": "Cash",
                    "date": "2026-06-15",
                    "remarks": "First installment",
                }),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(pay_res.status_code, 201)
            receipt_no = json.loads(pay_res.data)["payment"]["receiptNo"]

            edit_res = self.app.put(
                f"/api/erp/fees/payment/VBHS-2601/{receipt_no}",
                data=json.dumps({
                    "amount": 7500,
                    "feeHead": "Term 1 Fee",
                    "paymentMode": "UPI",
                    "date": "2026-06-16",
                    "remarks": "Corrected amount",
                }),
                headers={"X-ERP-Token": principal_token},
                content_type="application/json",
            )
            self.assertEqual(edit_res.status_code, 200)
            edit_data = json.loads(edit_res.data)
            self.assertEqual(edit_data["ledger"]["paidAmount"], 7500)
            self.assertEqual(edit_data["ledger"]["balanceDue"], 11500)

            del_res = self.app.delete(
                f"/api/erp/fees/payment/VBHS-2601/{receipt_no}",
                headers={"X-ERP-Token": principal_token},
            )
            self.assertEqual(del_res.status_code, 200)
            del_data = json.loads(del_res.data)
            self.assertEqual(del_data["ledger"]["paidAmount"], 0)
            self.assertEqual(del_data["ledger"]["balanceDue"], 19000)
        finally:
            app_module.ADMIN_PASSWORD = orig_pw
            app_module._erp_seeded_done = orig_seeded

if __name__ == "__main__":
    unittest.main()
