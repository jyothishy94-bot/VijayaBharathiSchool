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

    def test_erp_ai_assistant_rbac_and_confirm(self):
        import app as app_module

        orig_pw = app_module.ADMIN_PASSWORD
        orig_seeded = app_module._erp_seeded_done
        orig_gemini_fn = app_module._call_erp_ai_gemini
        orig_gemini_env = os.environ.get("GEMINI_API_KEY")
        app_module.ADMIN_PASSWORD = "Admin@VBHS2026"
        app_module._erp_seeded_done = False
        os.environ["GEMINI_API_KEY"] = "test-dummy-gemini-key"

        settings_backup = None
        if os.path.exists(app_module.SETTINGS_FILE):
            with open(app_module.SETTINGS_FILE, "r", encoding="utf-8") as f:
                settings_backup = f.read()

        notices_path = os.path.join(app_module.BASE_DIR, "notices.json")
        notices_backup = None
        if os.path.exists(notices_path):
            with open(notices_path, "r", encoding="utf-8") as f:
                notices_backup = f.read()

        try:
            # 1. Unauthenticated rejected with 401
            unauth_a = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Today's attendance"}),
                content_type="application/json",
            )
            self.assertEqual(unauth_a.status_code, 401)
            unauth_b = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({"action_type": "toggle_admissions", "payload": {"admissions_open": False}}),
                content_type="application/json",
            )
            self.assertEqual(unauth_b.status_code, 401)

            # 2. Principal login + seed students + create scoped teacher
            p_login = self.app.post(
                "/api/erp/login",
                data=json.dumps({"loginType": "staff", "username": "principal", "password": "Admin@VBHS2026"}),
                content_type="application/json",
            )
            self.assertEqual(p_login.status_code, 200)
            p_token = json.loads(p_login.data)["token"]

            self.app.post(
                "/api/erp/students",
                data=json.dumps({
                    "admissionNo": "VBHS-AI-01",
                    "rollNo": "01",
                    "studentName": "Aarav Reddy",
                    "grade": "Class 9",
                    "section": "A",
                    "birthDate": "2012-05-10",
                    "guardianName": "Suresh Reddy",
                    "phone": "9876543210",
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.app.post(
                "/api/erp/students",
                data=json.dumps({
                    "admissionNo": "VBHS-AI-02",
                    "rollNo": "01",
                    "studentName": "Meera Sharma",
                    "grade": "Class 8",
                    "section": "B",
                    "birthDate": "2013-07-12",
                    "guardianName": "Kiran Sharma",
                    "phone": "9876500000",
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )

            self.app.post(
                "/api/erp/teachers",
                data=json.dumps({
                    "username": "teacher.9a",
                    "password": "Pass@9A",
                    "name": "Lakshmi Teacher",
                    "assignedGrade": "Class 9",
                    "assignedSection": "A",
                    "status": "Active",
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )

            t_login = self.app.post(
                "/api/erp/login",
                data=json.dumps({"loginType": "staff", "username": "teacher.9a", "password": "Pass@9A"}),
                content_type="application/json",
            )
            self.assertEqual(t_login.status_code, 200)
            t_token = json.loads(t_login.data)["token"]

            s_login = self.app.post(
                "/api/erp/login",
                data=json.dumps({"loginType": "parent", "admissionNo": "VBHS-AI-01", "birthDate": "2012-05-10"}),
                content_type="application/json",
            )
            self.assertEqual(s_login.status_code, 200)
            s_token = json.loads(s_login.data)["token"]

            # 3. Parent rejected with 403 on both endpoints
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Today's attendance"}),
                    headers={"X-ERP-Token": s_token},
                    content_type="application/json",
                ).status_code,
                403,
            )
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    data=json.dumps({"action_type": "mark_attendance", "payload": {}}),
                    headers={"X-ERP-Token": s_token},
                    content_type="application/json",
                ).status_code,
                403,
            )

            # 4. Simulate malformed Gemini output -> clean deterministic fallback
            app_module._call_erp_ai_gemini = lambda *args, **kwargs: ("NOT_JSON {{{", "gemini-3.5-flash-lite")

            # Teacher allowed own section attendance query
            t_read = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Today's attendance"}),
                headers={"X-ERP-Token": t_token},
                content_type="application/json",
            )
            self.assertEqual(t_read.status_code, 200)
            t_read_data = json.loads(t_read.data)
            self.assertEqual(t_read_data["type"], "answer")
            self.assertEqual(len(t_read_data["rows"]), 1)
            self.assertEqual(t_read_data["rows"][0][1], "VBHS-AI-01")

            # Teacher rejected (403) for another class, fees modification, notices, admissions, teacher accounts, website settings
            for forbidden_msg in (
                "Show Class 8 attendance",
                "Close admissions",
                "Post a holiday notice tomorrow: Rain Holiday",
                "Collect 5000 fee for VBHS-AI-01",
                "Update fee for VBHS-AI-01 to 5000",
                "Modify website settings",
                "Update FA-1 Mathematics marks for VBHS-AI-02 to 20",
                "Change teacher password for teacher.9a",
            ):
                resp = self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": forbidden_msg}),
                    headers={"X-ERP-Token": t_token},
                    content_type="application/json",
                )
                self.assertEqual(resp.status_code, 403, f"Expected 403 for teacher prompt: {forbidden_msg}")

            # Tenglish attendance prompt targets specific absent student instead of marking whole section present
            teng_prev = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Aarav absent pettu"}),
                headers={"X-ERP-Token": t_token},
                content_type="application/json",
            )
            self.assertEqual(teng_prev.status_code, 200)
            teng_json = json.loads(teng_prev.data)
            self.assertEqual(teng_json["type"], "action_preview")
            self.assertEqual(teng_json["action_type"], "mark_attendance")
            self.assertEqual(teng_json["payload"]["records"].get("VBHS-AI-01"), "Absent")

            # Teacher rejected (403) on /confirm for Principal-only or out-of-scope actions
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    data=json.dumps({"action_type": "toggle_admissions", "payload": {"admissions_open": False}}),
                    headers={"X-ERP-Token": t_token},
                    content_type="application/json",
                ).status_code,
                403,
            )
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    data=json.dumps({
                        "action_type": "mark_attendance",
                        "payload": {
                            "dayType": "working",
                            "grade": "Class 8",
                            "section": "B",
                            "date": "2026-12-24",
                            "records": {"VBHS-AI-02": "Present"},
                        },
                    }),
                    headers={"X-ERP-Token": t_token},
                    content_type="application/json",
                ).status_code,
                403,
            )

            # Teacher allowed own section mark_attendance preview -> confirm -> then locked on 2nd attempt
            t_prev = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Mark my section present today"}),
                headers={"X-ERP-Token": t_token},
                content_type="application/json",
            )
            self.assertEqual(t_prev.status_code, 200)
            prev_json = json.loads(t_prev.data)
            self.assertEqual(prev_json["type"], "action_preview")
            self.assertEqual(prev_json["action_type"], "mark_attendance")

            t_conf = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({
                    "action_id": prev_json["action_id"],
                    "action_type": prev_json["action_type"],
                    "payload": prev_json["payload"],
                }),
                headers={"X-ERP-Token": t_token},
                content_type="application/json",
            )
            self.assertEqual(t_conf.status_code, 200)
            conf_json = json.loads(t_conf.data)
            self.assertTrue(conf_json["ok"])
            self.assertIn("attendance", conf_json["refresh_targets"])

            # 5. Principal preview -> verify not written yet -> confirm -> verify written & audit logged
            p_prev = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Close admissions"}),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(p_prev.status_code, 200)
            p_prev_json = json.loads(p_prev.data)
            self.assertEqual(p_prev_json["type"], "action_preview")
            self.assertTrue(app_module.load_settings().get("admissions_open", True))

            p_conf = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({
                    "action_id": p_prev_json["action_id"],
                    "action_type": p_prev_json["action_type"],
                    "payload": p_prev_json["payload"],
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(p_conf.status_code, 200)
            self.assertFalse(app_module.load_settings().get("admissions_open", True))

            # 6. Unrecognized message does NOT silently return generic Overview card
            unk_res = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "xyzzy frobnicate quux"}),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(unk_res.status_code, 200)
            unk_json = json.loads(unk_res.data)
            self.assertEqual(unk_json["type"], "clarify")
            self.assertNotIn("Overview for Vijaya Bharathi School", unk_json["reply"])

            # 7. List notices, edit notice, and destructive delete_all_notices
            list_not = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "List all notices"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(list_not["type"], "answer")
            self.assertGreaterEqual(len(list_not["rows"]), 1)

            edit_not_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Edit notice 1: Updated Annual Exam Circular"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(edit_not_prev["type"], "action_preview")
            self.assertEqual(edit_not_prev["action_type"], "edit_notice")
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    data=json.dumps({
                        "action_id": edit_not_prev["action_id"],
                        "action_type": edit_not_prev["action_type"],
                        "payload": edit_not_prev["payload"],
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).status_code,
                200,
            )

            del_all_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Delete all notices"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(del_all_prev["type"], "action_preview")
            self.assertEqual(del_all_prev["action_type"], "delete_all_notices")
            self.assertTrue(del_all_prev.get("isDestructive"))
            self.assertEqual(len(app_module.load_notices()), len(del_all_prev["payload"]["noticeIds"]))

            del_all_conf = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({
                    "action_id": del_all_prev["action_id"],
                    "action_type": del_all_prev["action_type"],
                    "payload": del_all_prev["payload"],
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(del_all_conf.status_code, 200)
            self.assertEqual(len(app_module.load_notices()), 0)

            # 8. Student CRUD (add -> clarify missing phone -> update -> lookup -> filter -> delete) & Teacher 403
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Delete all notices"}),
                    headers={"X-ERP-Token": t_token},
                    content_type="application/json",
                ).status_code,
                403,
            )
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Delete student Aarav Reddy"}),
                    headers={"X-ERP-Token": t_token},
                    content_type="application/json",
                ).status_code,
                403,
            )

            clarify_stu = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Edit Aarav's phone number"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(clarify_stu["type"], "clarify")

            lookup_stu = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Find student Aarav Reddy"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(lookup_stu["type"], "answer")
            self.assertIn("9876543210", lookup_stu["reply"])

            add_stu_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Add student Kiran Rao to Class 7 A, male, phone 9123456789"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(add_stu_prev["type"], "action_preview")
            self.assertEqual(add_stu_prev["action_type"], "add_student")
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    data=json.dumps({
                        "action_id": add_stu_prev["action_id"],
                        "action_type": add_stu_prev["action_type"],
                        "payload": add_stu_prev["payload"],
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).status_code,
                200,
            )

            del_stu_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Delete student Kiran Rao"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(del_stu_prev["type"], "action_preview")
            self.assertEqual(del_stu_prev["action_type"], "delete_student")
            self.assertTrue(del_stu_prev.get("isDestructive"))
            self.assertEqual(
                self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    data=json.dumps({
                        "action_id": del_stu_prev["action_id"],
                        "action_type": del_stu_prev["action_type"],
                        "payload": del_stu_prev["payload"],
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).status_code,
                200,
            )

            # 9. Cross-section Indian-name & typo-tolerant student search + duplicate disambiguation + multi-section attendance
            for extra_stu in (
                {"admissionNo": "VBHS-10A-01", "rollNo": "08", "studentName": "P. Rakshitha", "grade": "Class 10", "section": "A", "birthDate": "2011-03-10", "phone": "9000010001"},
                {"admissionNo": "VBHS-10C-01", "rollNo": "12", "studentName": "K. Babu Rao", "grade": "Class 10", "section": "C", "birthDate": "2011-04-12", "phone": "9000010002"},
                {"admissionNo": "VBHS-10C-02", "rollNo": "14", "studentName": "G. Rakshitha", "grade": "Class 10", "section": "C", "birthDate": "2011-05-14", "phone": "9000010003"},
                {"admissionNo": "VBHS-10D-01", "rollNo": "03", "studentName": "Deekshitha", "grade": "Class 10", "section": "D", "birthDate": "2011-06-03", "phone": "9000010004"},
                {"admissionNo": "VBHS-10D-02", "rollNo": "05", "studentName": "Pravasti", "grade": "Class 10", "section": "D", "birthDate": "2011-07-05", "phone": "9000010005"},
            ):
                self.app.post(
                    "/api/erp/students",
                    data=json.dumps(extra_stu),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                )

            # Spacing, transposition, phonetic, compact initial matching across all sections (not stuck in Section A)
            for q_name, exp_adm in (
                ("Mark K.Babu Rao absent", "VBHS-10C-01"),
                ("Mark K. Babu Roa absent", "VBHS-10C-01"),
                ("Mark Dheekshitha absent", "VBHS-10D-01"),
                ("Mark gorakshitha absent", "VBHS-10C-02"),
                ("Mark pravasthi absent", "VBHS-10D-02"),
            ):
                res_m = json.loads(
                    self.app.post(
                        "/api/erp/ai-assistant",
                        data=json.dumps({"message": q_name}),
                        headers={"X-ERP-Token": p_token},
                        content_type="application/json",
                    ).data
                )
                self.assertEqual(res_m["type"], "action_preview", f"Expected preview for {q_name}, got {res_m}")
                self.assertEqual(res_m["payload"]["records"].get(exp_adm), "Absent")

            # Duplicate name across Class 10 A & C -> clarify with Full Name, Roll No, Class-Section chips + Mark ALL of them
            dup_res = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Mark Rakshitha absent"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(dup_res["type"], "clarify")
            self.assertGreaterEqual(len(dup_res["rows"]), 2)
            self.assertTrue(any("Roll 14, Class 10 C" in opt for opt in dup_res["options"]))
            self.assertTrue(any("Mark ALL of them absent" in opt for opt in dup_res["options"]))

            # Clicking a specific disambiguation chip resolves directly to that single student
            chip_pick = next(opt for opt in dup_res["options"] if "Roll 14, Class 10 C" in opt)
            picked_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": chip_pick}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(picked_prev["type"], "action_preview")
            self.assertEqual(picked_prev["payload"]["grade"], "Class 10")
            self.assertEqual(picked_prev["payload"]["section"], "C")
            self.assertEqual(picked_prev["payload"]["records"].get("VBHS-10C-02"), "Absent")

            # Clicking "Mark ALL of them absent today" resolves across both 10-A and 10-C in one multi-section preview
            all_chip = next(opt for opt in dup_res["options"] if "Mark ALL of them" in opt)
            all_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({
                        "message": all_chip,
                        "history": [
                            {"role": "user", "text": "Mark Rakshitha absent"},
                            {"role": "assistant", "text": dup_res["reply"], "options": dup_res["options"]},
                        ],
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(all_prev["type"], "action_preview")
            self.assertEqual(len(all_prev["payload"]["section_updates"]), 2)

            # Multi-section "Mark Class 10 present today except K. Babu Rao, G. Rakshitha (Roll 14, Class 10 C), Pravasti"
            multi_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({
                        "message": "Mark Class 10 present today except K. Babu Rao, G. Rakshitha (Roll 14, Class 10 C), Pravasti"
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(multi_prev["type"], "action_preview")
            sec_updates = multi_prev["payload"]["section_updates"]
            self.assertEqual({(u["grade"], u["section"]) for u in sec_updates}, {("Class 10", "A"), ("Class 10", "C"), ("Class 10", "D")})

            multi_conf = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({
                    "action_id": multi_prev["action_id"],
                    "action_type": multi_prev["action_type"],
                    "payload": multi_prev["payload"],
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(multi_conf.status_code, 200)
            self.assertTrue(json.loads(multi_conf.data)["ok"])

            # 0-match query states exact searched scope + closest suggestions
            miss_res = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Mark Pravasthii absent in Class 10"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            # Pravasthii matches Pravasti cleanly via phonetic/fuzzy OR if unknown name, shows Class 10 (Sections A, C, D)
            miss_none = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Find student Zzzqwertyy in Class 10"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(miss_none["type"], "clarify")
            self.assertIn("Class 10", miss_none["reply"])
            self.assertIn("Sections A, C, D", miss_none["reply"])

            # Clearing optional field via follow-up pronoun + keeping empty, then re-updating later
            upd_stu = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Update phone for VBHS-2601 to 9876543210"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(upd_stu["type"], "action_preview")
            self.assertEqual(upd_stu["payload"]["updates"]["phone"], "9876543210")

            clr_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({
                        "message": "Remove that number and keep empty",
                        "history": [
                            {"role": "user", "text": "Update phone for VBHS-2601"},
                            {"role": "assistant", "text": "What new value would you like to set for K. Babu Rao (VBHS-2601)? Current phone: 5712678902, Class: Class 10 - Sec A."},
                        ],
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(clr_prev["type"], "action_preview")
            self.assertEqual(clr_prev["action_type"], "update_student")
            self.assertEqual(clr_prev["payload"]["admissionNo"], "VBHS-2601")
            self.assertIn("phone", clr_prev["payload"]["updates"])
            self.assertEqual(clr_prev["payload"]["updates"]["phone"], "")
            self.assertEqual(clr_prev["changes"][0]["after"], "— (Empty)")

            clr_conf = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({
                    "action_id": clr_prev["action_id"],
                    "action_type": clr_prev["action_type"],
                    "payload": clr_prev["payload"],
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(clr_conf.status_code, 200)
            self.assertTrue(json.loads(clr_conf.data)["ok"])

            # Verify empty phone persists and lookup displays cleanly as "—"
            stu_lkp = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Find student VBHS-2601"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(stu_lkp["type"], "answer")
            phone_hl = next((h for h in stu_lkp["highlights"] if h["label"] == "Phone"), None)
            self.assertIsNotNone(phone_hl)
            self.assertEqual(phone_hl["value"], "—")

            # Verify updating phone again afterward works cleanly from "—" to new value
            reupd_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Update phone for VBHS-2601 to 9123456780"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(reupd_prev["type"], "action_preview")
            self.assertEqual(reupd_prev["changes"][0]["before"], "—")
            self.assertEqual(reupd_prev["changes"][0]["after"], "9123456780")

            # Compulsory field clear is refused directly (no clarify loop)
            comp_refuse = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Remove student name for VBHS-2601 and keep empty"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(comp_refuse["type"], "answer")
            self.assertIn("unable to do that", comp_refuse["reply"].lower())
            self.assertIn("compulsory", comp_refuse["reply"].lower())

            # Notice: clear optional description vs refuse compulsory title
            not_clr_desc = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Clear notice 1 message and keep empty"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertIn(not_clr_desc["type"], ("action_preview", "answer"))
            not_clr_title = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Remove notice 1 title and keep empty"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(not_clr_title["type"], "answer")
            self.assertIn("unable to do that", not_clr_title["reply"].lower())

            # Full Single + Bulk Edit Parity Tests:
            # 1) Bulk fee assignment ("Add 40,000 for each student as fee") + live ledger query reflection
            bulk_fee_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Add 40,000 for each student as fee"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(bulk_fee_prev["type"], "action_preview")
            self.assertEqual(bulk_fee_prev["action_type"], "set_fee_structure")
            self.assertIn("BULK", bulk_fee_prev.get("scopeBadge", ""))
            self.assertGreaterEqual(len(bulk_fee_prev["payload"]["items"]), 5)

            bulk_fee_conf = self.app.post(
                "/api/erp/ai-assistant/confirm",
                data=json.dumps({
                    "action_id": bulk_fee_prev["action_id"],
                    "action_type": bulk_fee_prev["action_type"],
                    "payload": bulk_fee_prev["payload"],
                }),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(bulk_fee_conf.status_code, 200)
            self.assertIn("fees", json.loads(bulk_fee_conf.data)["refresh_targets"])

            # Verify Class-wise pending fees reflects added 40,000 per student
            cw_fees = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Class-wise pending fees"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(cw_fees["type"], "answer")
            self.assertIn("₹", cw_fees["reply"])

            # 2) Follow-up scope merge ("All students of 10th") after fee command
            follow_fee = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({
                        "message": "All students of 10th",
                        "history": [
                            {"role": "user", "text": "Set fee to 45000"},
                            {"role": "assistant", "text": "Which student, section, class, or whole school should I update the fees for?"},
                        ],
                    }),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(follow_fee["type"], "action_preview")
            self.assertEqual(follow_fee["action_type"], "set_fee_structure")
            self.assertIn("Class 10", follow_fee["summary"])

            # 3) Bulk student gender update across multiple sections ("10th C and 10th D")
            bulk_stu_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Set gender to Female for all students in 10th C and 10th D"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(bulk_stu_prev["type"], "action_preview")
            self.assertIn("update_student", bulk_stu_prev["action_type"])

            # 4) Holiday date range across all classes + removal
            hol_prev = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Mark 25 Dec to 27 Dec as holiday for all classes"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(hol_prev["type"], "action_preview")
            self.assertEqual(hol_prev["action_type"], "manage_holidays")
            self.assertGreaterEqual(len(hol_prev["payload"]["dates"]), 3)

            # 5) Marks grace bonus + max-mark validation refusal
            marks_over = json.loads(
                self.app.post(
                    "/api/erp/ai-assistant",
                    data=json.dumps({"message": "Set FA-1 Mathematics marks to 35 for all students in Class 10 A"}),
                    headers={"X-ERP-Token": p_token},
                    content_type="application/json",
                ).data
            )
            self.assertEqual(marks_over["type"], "answer")
            self.assertIn("unable to do that", marks_over["reply"].lower())

            # 6) Teacher RBAC refusal on bulk fees
            t_fee_block = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Add 40,000 for each student as fee"}),
                headers={"X-ERP-Token": t_token},
                content_type="application/json",
            )
            self.assertEqual(t_fee_block.status_code, 403)

            # 7) PART 1: Class Strength table & Admission Requests vs Seat Availability
            cs_resp = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "How many students are there per class?"}),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(cs_resp.status_code, 200)
            cs_data = json.loads(cs_resp.data)
            self.assertEqual(cs_data["type"], "answer")
            self.assertEqual(
                cs_data["columns"],
                ["CLASS", "SECTION", "STUDENTS", "BOYS", "GIRLS", "IIT TRACK"],
            )
            self.assertEqual(
                [h["label"] for h in cs_data["highlights"]],
                ["TOTAL STUDENTS", "CLASSES COVERED", "SECTIONS", "BOYS / GIRLS", "IIT TRACK"],
            )
            self.assertGreaterEqual(len(cs_data["rows"]), 2)

            sec_cnt_resp = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "section-wise student count"}),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(sec_cnt_resp.status_code, 200)
            sec_cnt_data = json.loads(sec_cnt_resp.data)
            self.assertEqual(
                sec_cnt_data["columns"],
                ["CLASS", "SECTION", "STUDENTS", "BOYS", "GIRLS", "IIT TRACK"],
            )

            adm_req_resp = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "What about admission request"}),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(adm_req_resp.status_code, 200)
            adm_req_data = json.loads(adm_req_resp.data)
            self.assertEqual(adm_req_data["type"], "answer")
            self.assertEqual(
                adm_req_data["columns"],
                ["REF ID", "APPLICANT NAME", "CLASS", "PARENT PHONE", "STATUS", "DATE"],
            )
            self.assertEqual(
                [h["label"] for h in adm_req_data["highlights"]],
                ["TOTAL APPLICATIONS", "PENDING REVIEW", "APPROVED", "REJECTED", "ADMISSIONS STATUS"],
            )
            self.assertIn("Seat availability", adm_req_data["suggested_followups"])

            seat_resp = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "Seat availability"}),
                headers={"X-ERP-Token": p_token},
                content_type="application/json",
            )
            self.assertEqual(seat_resp.status_code, 200)
            seat_data = json.loads(seat_resp.data)
            self.assertEqual(seat_data["columns"], ["Class", "Open Seats", "Status", "IIT Remaining"])

            # Teacher cannot view admission requests
            t_adm_req = self.app.post(
                "/api/erp/ai-assistant",
                data=json.dumps({"message": "What about admission request"}),
                headers={"X-ERP-Token": t_token},
                content_type="application/json",
            )
            self.assertEqual(t_adm_req.status_code, 403)

            # 8) PART 2 & 3: Snap-to-Marks / Attendance Scan & Voice-to-ERP
            orig_mm_fn = app_module._call_erp_ai_gemini_multimodal
            try:
                # Scan auth & RBAC checks
                self.assertEqual(
                    self.app.post("/api/erp/ai-assistant/scan-register", json={}).status_code,
                    401,
                )
                self.assertEqual(
                    self.app.post(
                        "/api/erp/ai-assistant/scan-register",
                        json={"imageBase64": "aGVsbG8="},
                        headers={"X-ERP-Token": s_token},
                    ).status_code,
                    403,
                )
                self.assertEqual(
                    self.app.post(
                        "/api/erp/ai-assistant/scan-register",
                        json={"imageBase64": "aGVsbG8=", "hint": "Class 8 B marks"},
                        headers={"X-ERP-Token": t_token},
                    ).status_code,
                    403,
                )

                # Mock Gemini Vision returning FA-1 Mathematics marks for Class 9 A (1 valid + 1 over-max)
                app_module._call_erp_ai_gemini_multimodal = lambda *args, **kwargs: (
                    json.dumps({
                        "mode": "marks",
                        "class_name": "Class 9",
                        "section": "A",
                        "exam_type": "FA-1",
                        "subject": "Mathematics",
                        "max_marks": 25,
                        "rows": [
                            {"roll_no": "01", "raw_name": "Aarav Reddi", "value": "23", "confidence": "high", "note": ""},
                            {"roll_no": "99", "raw_name": "Unknown Boy", "value": "30", "confidence": "low", "note": "Unclear"},
                        ],
                    }),
                    "gemini-3.5-flash-lite",
                )
                scan_resp = self.app.post(
                    "/api/erp/ai-assistant/scan-register",
                    json={"imageBase64": "aGVsbG8=", "mimeType": "image/jpeg", "hint": "9th A Maths FA1"},
                    headers={"X-ERP-Token": t_token},
                )
                self.assertEqual(scan_resp.status_code, 200)
                scan_data = json.loads(scan_resp.data)
                self.assertEqual(scan_data["type"], "scan_preview")
                self.assertEqual(scan_data["mode"], "marks")
                self.assertEqual(scan_data["matchedCount"], 1)
                self.assertTrue(scan_data["rows"][1]["needsReview"])

                # Confirm scanned mark with source="ai_scan"
                scan_conf = self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    json={
                        "action_id": scan_data["action_id"],
                        "action_type": "update_marks",
                        "source": "ai_scan",
                        "payload": {
                            "examName": "FA-1",
                            "entries": [{"examName": "FA-1", "admissionNo": "VBHS-AI-01", "subject": "Mathematics", "score": 23, "absent": False}],
                        },
                    },
                    headers={"X-ERP-Token": t_token},
                )
                self.assertEqual(scan_conf.status_code, 200)

                # Voice-to-ERP: transcription + RBAC + preview
                app_module._call_erp_ai_gemini_multimodal = lambda *args, **kwargs: (
                    json.dumps({"transcript": "Close admissions"}),
                    "gemini-3.5-flash-lite",
                )
                v_forbid = self.app.post(
                    "/api/erp/ai-assistant/voice",
                    json={"audioBase64": "aGVsbG8=", "mimeType": "audio/webm"},
                    headers={"X-ERP-Token": t_token},
                )
                self.assertEqual(v_forbid.status_code, 403)
                self.assertEqual(json.loads(v_forbid.data)["transcript"], "Close admissions")

                v_ok = self.app.post(
                    "/api/erp/ai-assistant/voice",
                    json={"audioBase64": "aGVsbG8=", "mimeType": "audio/webm"},
                    headers={"X-ERP-Token": p_token},
                )
                self.assertEqual(v_ok.status_code, 200)
                v_ok_data = json.loads(v_ok.data)
                self.assertEqual(v_ok_data["transcript"], "Close admissions")
                self.assertEqual(v_ok_data["type"], "action_preview")

                # 9) Bug Fix #1: 5-Mode Photo Scan (verify_students, update_students_scan, image_qa, holidayWarning)
                app_module._call_erp_ai_gemini_multimodal = lambda *args, **kwargs: (
                    json.dumps({
                        "mode": "attendance",  # Even if Vision guesses attendance, server respects user prompt + phone list!
                        "class_name": "Class 9",
                        "section": "A",
                        "notes": "Only student name and phone number provided",
                        "rows": [
                            {"roll_no": "01", "sheet_name": "Aarav Reddy", "sheet_phone": "9999988888", "value": "", "confidence": "high", "note": ""},
                        ],
                    }),
                    "gemini-3.5-flash-lite",
                )
                ver_resp = self.app.post(
                    "/api/erp/ai-assistant/scan-register",
                    json={"imageBase64": "aGVsbG8=", "mimeType": "image/jpeg", "hint": "Check the names and phone numbers whether they match properly or not"},
                    headers={"X-ERP-Token": p_token},
                )
                self.assertEqual(ver_resp.status_code, 200)
                ver_data = json.loads(ver_resp.data)
                self.assertEqual(ver_data["type"], "answer")
                self.assertEqual(ver_data["columns"], ["ROLL", "DB STUDENT", "SHEET NAME", "DB PHONE", "SHEET PHONE", "STATUS"])
                self.assertIn("Phone Mismatch", ver_data["rows"][0][5])
                self.assertIn("phone_sync_preview", ver_data)
                self.assertEqual(ver_data["phone_sync_preview"]["mode"], "update_students_scan")

                # Teacher gets verification answer WITHOUT phone_sync_preview, and gets 403 on update_students_scan
                t_ver_resp = self.app.post(
                    "/api/erp/ai-assistant/scan-register",
                    json={"imageBase64": "aGVsbG8=", "mimeType": "image/jpeg", "hint": "Check the names and phone numbers"},
                    headers={"X-ERP-Token": t_token},
                )
                self.assertEqual(t_ver_resp.status_code, 200)
                self.assertNotIn("phone_sync_preview", json.loads(t_ver_resp.data))

                self.assertEqual(
                    self.app.post(
                        "/api/erp/ai-assistant/scan-register",
                        json={"imageBase64": "aGVsbG8=", "mimeType": "image/jpeg", "hint": "Update phone numbers from this photo"},
                        headers={"X-ERP-Token": t_token},
                    ).status_code,
                    403,
                )

                # Principal update_students_scan -> confirm updates student phone
                upd_scan_resp = self.app.post(
                    "/api/erp/ai-assistant/scan-register",
                    json={"imageBase64": "aGVsbG8=", "mimeType": "image/jpeg", "hint": "Update phone numbers from this photo"},
                    headers={"X-ERP-Token": p_token},
                )
                self.assertEqual(upd_scan_resp.status_code, 200)
                upd_scan_data = json.loads(upd_scan_resp.data)
                self.assertEqual(upd_scan_data["type"], "scan_preview")
                self.assertEqual(upd_scan_data["mode"], "update_students_scan")
                self.assertEqual(upd_scan_data["action_type"], "update_students")

                # General image_qa mode
                app_module._call_erp_ai_gemini_multimodal = lambda *args, **kwargs: (
                    json.dumps({
                        "mode": "image_qa",
                        "answer_text": "The circular states school reopens on Monday.",
                        "rows": [],
                    }),
                    "gemini-3.5-flash-lite",
                )
                qa_resp = self.app.post(
                    "/api/erp/ai-assistant/scan-register",
                    json={"imageBase64": "aGVsbG8=", "mimeType": "image/jpeg", "hint": "When does school reopen according to this circular?"},
                    headers={"X-ERP-Token": p_token},
                )
                self.assertEqual(qa_resp.status_code, 200)
                self.assertEqual(json.loads(qa_resp.data)["type"], "answer")
                self.assertIn("Monday", json.loads(qa_resp.data)["reply"])

                # 10) Bug Fix #2: Holiday detection on duplicate "Mark today as a holiday" & working-day warnings
                hol_today_prev = json.loads(
                    self.app.post(
                        "/api/erp/ai-assistant",
                        data=json.dumps({"message": "Mark today as a holiday"}),
                        headers={"X-ERP-Token": p_token},
                        content_type="application/json",
                    ).data
                )
                self.assertEqual(hol_today_prev["type"], "action_preview")
                self.assertEqual(hol_today_prev["action_type"], "manage_holidays")
                hol_conf = self.app.post(
                    "/api/erp/ai-assistant/confirm",
                    json={
                        "action_id": hol_today_prev["action_id"],
                        "action_type": hol_today_prev["action_type"],
                        "payload": hol_today_prev["payload"],
                    },
                    headers={"X-ERP-Token": p_token},
                )
                self.assertEqual(hol_conf.status_code, 200)

                # Saying "Mark today as a holiday" again returns read-only answer (not Working / Unmarked!)
                hol_dup = json.loads(
                    self.app.post(
                        "/api/erp/ai-assistant",
                        data=json.dumps({"message": "Mark today as a holiday"}),
                        headers={"X-ERP-Token": p_token},
                        content_type="application/json",
                    ).data
                )
                self.assertEqual(hol_dup["type"], "answer")
                self.assertIn("already marked as a holiday", hol_dup["reply"].lower())
                self.assertIn("Change holiday reason", hol_dup["suggested_followups"])

                # Marking attendance on that holiday warns cleanly
                att_on_hol = json.loads(
                    self.app.post(
                        "/api/erp/ai-assistant",
                        data=json.dumps({"message": "Mark Aarav absent today"}),
                        headers={"X-ERP-Token": p_token},
                        content_type="application/json",
                    ).data
                )
                self.assertEqual(att_on_hol["type"], "action_preview")
                self.assertTrue(att_on_hol["isDestructive"])
                self.assertIn("Holiday", att_on_hol["reply"])

                # Removing / reverting to working day clears holiday cleanly
                hol_rm = json.loads(
                    self.app.post(
                        "/api/erp/ai-assistant",
                        data=json.dumps({"message": "Mark today as working day"}),
                        headers={"X-ERP-Token": p_token},
                        content_type="application/json",
                    ).data
                )
                self.assertEqual(hol_rm["type"], "action_preview")
                self.assertEqual(hol_rm["payload"]["mode"], "remove_holidays")
            finally:
                app_module._call_erp_ai_gemini_multimodal = orig_mm_fn

            audit_path = os.path.join(app_module.TMP_DATA_DIR, "audit_logs.jsonl")
            self.assertTrue(os.path.exists(audit_path))
            with open(audit_path, "r", encoding="utf-8") as f:
                lines = [json.loads(line) for line in f if line.strip()]
            self.assertTrue(any(item.get("source") == "ai_assistant" for item in lines))
            self.assertTrue(any(item.get("source") == "ai_scan" for item in lines))
        finally:
            app_module._call_erp_ai_gemini = orig_gemini_fn
            app_module.ADMIN_PASSWORD = orig_pw
            app_module._erp_seeded_done = orig_seeded
            if orig_gemini_env is None:
                os.environ.pop("GEMINI_API_KEY", None)
            else:
                os.environ["GEMINI_API_KEY"] = orig_gemini_env
            if settings_backup is not None:
                with open(app_module.SETTINGS_FILE, "w", encoding="utf-8") as f:
                    f.write(settings_backup)
            elif os.path.exists(app_module.SETTINGS_FILE):
                os.remove(app_module.SETTINGS_FILE)
            if notices_backup is not None:
                with open(notices_path, "w", encoding="utf-8") as f:
                    f.write(notices_backup)
            elif os.path.exists(notices_path):
                os.remove(notices_path)

if __name__ == "__main__":
    unittest.main()
