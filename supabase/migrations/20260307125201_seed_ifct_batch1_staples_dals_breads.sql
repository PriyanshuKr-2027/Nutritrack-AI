-- IFCT 2017 Seed — Batch 1: Dals, Rice, Breads, Dairy, Basic Vegetables
INSERT INTO ifct_foods (name, local_names, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g) VALUES

-- ── DALS (raw) ──────────────────────────────────────────────────────────────
('Moong Dal (Yellow, Raw)',      ARRAY['Mung dal','Green gram split'],  340, 24.5, 56.7, 1.2, 7.6),
('Moong Dal (Yellow, Cooked)',   ARRAY['Mung dal cooked'],              104,  7.0, 17.0, 0.4, 0.8),
('Masoor Dal (Red Lentil, Raw)', ARRAY['Red lentil','Lal masoor'],      343, 25.1, 59.0, 0.7, 4.0),
('Masoor Dal (Cooked)',          ARRAY['Lal masoor pakao'],             116,  8.8, 19.5, 0.5, 1.1),
('Toor Dal (Arhar Dal, Raw)',    ARRAY['Pigeon pea','Arhar'],           335, 22.3, 57.6, 1.7, 5.7),
('Toor Dal (Cooked)',            ARRAY['Arhar dal cooked'],             102,  6.8, 17.9, 0.4, 0.9),
('Dal Makhani',                  ARRAY['Black dal','Makhni dal'],       132,  6.2, 13.1, 6.2, 3.8),
('Urad Dal (Black Gram, Raw)',   ARRAY['Black gram','Maa di dal'],      347, 25.1, 59.6, 1.4, 3.5),
('Urad Dal (Cooked)',            ARRAY['Maa di dal cooked'],            105,  7.4, 18.4, 0.8, 1.0),
('Chana Dal (Raw)',              ARRAY['Bengal gram split','Chane ki dal'], 372, 20.1, 61.2, 5.3, 4.9),
('Chana Dal (Cooked)',           ARRAY['Chane ki dal cooked'],          164,  8.2, 24.8, 3.0, 3.2),
('Rajma (Kidney Beans, Raw)',    ARRAY['Red kidney beans','Lal rajma'], 346, 22.9, 60.6, 1.3, 6.4),
('Rajma (Cooked)',               ARRAY['Dal rajma'],                    127,  8.7, 22.8, 0.5, 6.4),
('Rajma Masala',                 ARRAY['Rajma curry'],                  112,  6.0, 14.2, 3.6, 4.2),
('Chole (Chickpeas, Raw)',       ARRAY['Kabuli chana','White chickpeas'], 360, 17.1, 60.9, 5.3, 17.4),
('Chole Masala',                 ARRAY['Chana masala','Pindi chole'],   164,  8.9, 27.4, 2.7,  7.6),
('Moong Dal (Whole Green, Raw)', ARRAY['Sabut moong','Whole mung'],     334, 24.0, 56.7, 1.3, 8.0),
('Kadhi',                        ARRAY['Punjabi kadhi','Pakodi kadhi'],  75,  3.2,  8.7, 3.1, 0.6),

-- ── RICE ─────────────────────────────────────────────────────────────────────
('White Rice (Raw)',             ARRAY['Chawal','Polished rice'],       356,  6.8, 78.2, 0.5, 0.2),
('White Rice (Cooked)',          ARRAY['Pakka chawal','Ubla chawal'],   130,  2.7, 28.6, 0.2, 0.2),
('Brown Rice (Raw)',             ARRAY['Brown chawal','Unpolished rice'], 362, 7.5, 76.2, 2.0, 3.2),
('Brown Rice (Cooked)',          ARRAY['Brown chawal cooked'],          132,  2.8, 27.6, 0.7, 1.6),
('Basmati Rice (Raw)',           ARRAY['Basmati chawal','Sugandhit chawal'], 349, 7.4, 78.0, 0.4, 0.4),
('Basmati Rice (Cooked)',        ARRAY['Pakka basmati'],                138,  3.0, 31.2, 0.2, 0.3),

-- ── WHEAT & BREADS ───────────────────────────────────────────────────────────
('Whole Wheat Flour (Atta)',     ARRAY['Atta','Gehun ka atta'],         341, 12.1, 69.4, 1.7, 1.9),
('Roti (Plain, No Fat)',         ARRAY['Chapati without ghee','Phulka'], 218,  7.7, 44.8, 1.5, 1.9),
('Chapati (with Ghee)',          ARRAY['Chapati with ghee','Roti with ghee'], 300, 7.9, 52.9, 7.9, 1.2),
('Phulka',                       ARRAY['Thin roti','Fulka'],            218,  7.7, 44.8, 1.5, 1.9),
('Paratha (Plain)',              ARRAY['Plain paratha'],                 326,  7.7, 51.0, 11.4, 1.5),
('Paratha (Aloo Stuffed)',       ARRAY['Aloo ka paratha','Stuffed paratha'], 261, 5.8, 38.3, 10.1, 1.8),
('Paratha (Gobi Stuffed)',       ARRAY['Gobi paratha'],                 244,  6.4, 36.4,  9.2, 2.4),
('Puri',                         ARRAY['Poori'],                        403,  7.6, 49.8, 20.8, 1.0),
('Bhatura',                      ARRAY['Bhatoora'],                     358,  9.0, 56.0, 11.8, 0.9),
('Naan',                         ARRAY['Tandoori naan','Leavened bread'], 310, 9.2, 55.0,  6.7, 1.4),
('Tandoori Roti',                ARRAY['Tandur roti'],                  252,  8.4, 47.7,  3.3, 1.8),
('Missi Roti',                   ARRAY['Besan roti','Mixed flour roti'], 291, 11.8, 46.6,  7.4, 3.0),
('Maida (Refined Flour)',        ARRAY['All-purpose flour','White flour'], 348, 10.3, 73.9, 0.9, 0.4),
('Suji (Semolina)',              ARRAY['Rava','Sooji'],                  348,  9.5, 73.5,  1.0, 0.5),
('Besan (Chickpea Flour)',       ARRAY['Gram flour','Chane ka atta'],   387, 22.5, 59.8,  6.7, 4.3),

-- ── DAIRY ────────────────────────────────────────────────────────────────────
('Whole Milk',                   ARRAY['Doodh','Full fat milk'],         61,  3.2,  4.5,  3.4, 0.0),
('Toned Milk',                   ARRAY['Double toned milk'],             46,  3.5,  5.0,  1.5, 0.0),
('Curd (Dahi, Full Fat)',        ARRAY['Dahi','Plain yogurt'],           60,  3.1,  3.7,  3.4, 0.0),
('Curd (Dahi, Low Fat)',         ARRAY['Low fat dahi'],                  45,  3.6,  4.6,  1.4, 0.0),
('Paneer (Cottage Cheese)',      ARRAY['Fresh paneer','Chena'],         265, 18.3,  1.2, 20.8, 0.0),
('Paneer (Low Fat)',             ARRAY['Skimmed milk paneer'],           168, 19.1,  3.1,  8.6, 0.0),
('Ghee',                         ARRAY['Clarified butter','Desi ghee'],  900,  0.0,  0.0, 99.7, 0.0),
('Butter',                       ARRAY['Makhan'],                        717,  0.5,  0.1, 81.0, 0.0),
('Lassi (Sweet)',                ARRAY['Sweet lassi','Meethi lassi'],     74,  3.3, 10.5,  2.0, 0.0),
('Lassi (Salted/Buttermilk)',    ARRAY['Chaas','Buttermilk','Mattha'],   27,  1.0,  4.0,  0.6, 0.0),
('Khoa/Mawa',                    ARRAY['Khoya','Reduced milk solids'],  421, 19.4, 25.5, 28.6, 0.0),
('Milk Cream',                   ARRAY['Malai','Fresh cream'],           246,  2.3,  3.6, 25.2, 0.0),

-- ── EGGS & CHICKEN ───────────────────────────────────────────────────────────
('Chicken (Broiler, Raw)',       ARRAY['Murgi','Broiler chicken'],       110, 18.0,  0.0,  4.3, 0.0),
('Chicken (Roasted/Grilled)',    ARRAY['Grilled chicken','Tandoori murgi'], 165, 25.0, 0.0, 7.0, 0.0),
('Egg (Hen, Whole, Raw)',        ARRAY['Anda','Hen egg'],                 173,  13.3,  0.0, 13.3, 0.0),
('Egg White (Raw)',              ARRAY['Ande ka safed','Egg albumen'],    52,  10.9,  0.7,  0.2, 0.0),
('Egg Yolk (Raw)',               ARRAY['Ande ki zardi'],                 358,  17.6,  0.3, 31.9, 0.0)

ON CONFLICT DO NOTHING;;
