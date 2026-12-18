-- IFCT 2017 Seed — Batch 2: Curries, South Indian, Snacks, Street Food
INSERT INTO ifct_foods (name, local_names, calories_per_100g, protein_per_100g, carbs_per_100g, fat_per_100g, fiber_per_100g) VALUES

-- ── PANEER CURRIES ────────────────────────────────────────────────────────────
('Palak Paneer',                ARRAY['Saag paneer','Spinach cottage cheese'], 156, 8.4,  7.2, 10.5, 2.1),
('Matar Paneer',                ARRAY['Mattar paneer','Peas paneer'],          161, 8.0, 11.6,  9.4, 2.4),
('Kadai Paneer',                ARRAY['Karahi paneer'],                        201, 9.6, 10.3, 14.1, 1.8),
('Paneer Butter Masala',        ARRAY['Paneer makhani'],                       210, 9.2,  9.8, 15.2, 1.2),
('Paneer Tikka Masala',         ARRAY['Tikka masala paneer'],                  196, 11.0, 8.4, 13.5, 1.0),
('Shahi Paneer',                ARRAY['Royal paneer curry'],                   231, 9.4, 11.2, 17.2, 0.8),

-- ── VEG CURRIES ───────────────────────────────────────────────────────────────
('Aloo Gobhi',                  ARRAY['Potato cauliflower sabzi'],              85, 2.6, 12.0,  3.5, 2.8),
('Aloo Matar',                  ARRAY['Potato peas sabzi'],                     98, 3.0, 15.8,  3.2, 2.5),
('Aloo Palak',                  ARRAY['Spinach potato curry'],                  79, 2.5, 10.8,  3.2, 2.2),
('Bhindi Masala',               ARRAY['Okra masala','Lady finger sabzi'],        98, 2.5,  9.4,  5.7, 3.6),
('Mix Vegetable Curry',         ARRAY['Mixed veg sabzi','Navratan sabzi'],       92, 2.4, 11.2,  4.5, 2.6),
('Baingan Bharta',              ARRAY['Smoked eggplant','Brinjal bharta'],       72, 2.0,  8.0,  3.7, 3.2),
('Dum Aloo',                    ARRAY['Kashmiri dum aloo','Baby potato curry'], 142, 2.8, 18.2,  6.8, 2.0),
('Lauki Sabzi',                 ARRAY['Bottle gourd sabzi','Ghia sabzi'],        45, 0.9,  5.8,  2.4, 1.6),
('Palak Dal',                   ARRAY['Spinach lentil soup'],                    98, 6.2, 12.4,  2.6, 2.8),
('Aloo Jeera',                  ARRAY['Jeera aloo','Cumin potato'],             115, 2.3, 18.6,  4.1, 2.1),
('Methi Aloo',                  ARRAY['Fenugreek potato sabzi'],                102, 2.8, 14.6,  4.2, 2.6),

-- ── NON-VEG CURRIES ──────────────────────────────────────────────────────────
('Butter Chicken',              ARRAY['Murgh makhani','Chicken makhani'],       152, 11.0,  8.4,  8.3, 0.8),
('Chicken Curry',               ARRAY['Murgh curry','Chicken gravy'],           127, 10.4,  5.8,  7.1, 0.6),
('Egg Curry',                   ARRAY['Anda curry','Egg masala'],               133,  9.0,  5.6,  8.4, 0.5),
('Mutton Curry',                ARRAY['Gosht curry','Lamb curry'],              196, 15.8,  4.2, 13.2, 0.4),
('Fish Curry',                  ARRAY['Machhli curry','Meen kuzhambu'],         109, 13.6,  4.3,  4.5, 0.5),

-- ── SOUTH INDIAN ─────────────────────────────────────────────────────────────
('Plain Dosa',                  ARRAY['Sada dosa','Rice crepe'],               168,  4.7, 30.0,  3.8, 1.5),
('Masala Dosa',                 ARRAY['Aloo masala dosa'],                      171,  4.7, 29.3,  4.5, 1.8),
('Rava Dosa',                   ARRAY['Sooji dosa','Semolina crepe'],           149,  4.6, 27.6,  3.0, 0.8),
('Set Dosa',                    ARRAY['Sponge dosa','Thick dosa'],              156,  4.3, 29.4,  2.9, 1.2),
('Idli',                        ARRAY['Steamed rice cake','Idly'],              132,  4.3, 26.5,  0.8, 0.9),
('Medu Vada',                   ARRAY['Ulundu vada','Urad dal vada'],           322, 14.3, 36.4, 13.0, 2.8),
('Sambhar Vada',                ARRAY['Sambar vada'],                           285, 10.6, 32.8, 12.0, 2.6),
('Sambar',                      ARRAY['Saambhar','Lentil vegetable soup'],       55,  3.1,  7.6,  1.6, 2.3),
('Rasam',                       ARRAY['Pepper water','Chaaru'],                  25,  1.3,  3.5,  0.8, 0.6),
('Coconut Chutney',             ARRAY['Nariyal chutney','Thengai chutney'],     248,  3.5, 10.4, 22.0, 6.5),
('Tomato Chutney',              ARRAY['Tamatar chutney','Thakkali chutney'],     58,  1.4,  8.8,  2.2, 2.0),
('Uttapam',                     ARRAY['Oothappam','Thick rice pancake'],         143,  4.8, 26.1,  2.5, 1.4),
('Pongal (Ven)',                ARRAY['Khara pongal','Savory rice'],            191,  5.7, 30.0,  6.1, 1.3),
('Upma',                        ARRAY['Uppittu','Semolina upma'],               143,  3.7, 21.7,  5.2, 1.0),
('Appam',                       ARRAY['Palappam','Rice hoppers'],               155,  3.8, 31.0,  2.0, 0.6),

-- ── SNACKS ────────────────────────────────────────────────────────────────────
('Samosa (Veg)',                 ARRAY['Aloo samosa','Singara'],                308,  5.7, 38.7, 15.1, 2.4),
('Onion Pakoda',                ARRAY['Kanda bhaji','Pyaz pakora'],             266,  6.5, 30.6, 13.6, 2.8),
('Aloo Pakoda',                 ARRAY['Potato fritters','Potato pakora'],       256,  5.8, 32.1, 12.4, 2.2),
('Pav Bhaji',                   ARRAY['Mumbai pav bhaji'],                      150,  4.2, 22.6,  5.1, 2.8),
('Chole Bhature',               ARRAY['Chole bhatoore'],                        252,  8.0, 37.1,  8.0, 3.9),
('Aloo Tikki',                  ARRAY['Potato cutlet','Tikki'],                 153,  3.0, 24.8,  5.2, 2.0),
('Dhokla',                      ARRAY['Khaman dhokla','Steamed gram cake'],     160,  6.7, 27.7,  2.9, 1.2),
('Khandvi',                     ARRAY['Patuli','Steamed gram roll'],            131,  6.6, 18.4,  3.3, 0.9),
('Poha',                        ARRAY['Beaten rice','Flattened rice snack'],    180,  3.5, 36.4,  3.0, 1.2),
('Upma (Rava)',                 ARRAY['Sooji upma'],                            143,  3.7, 21.7,  5.2, 1.0),
('Bhel Puri',                   ARRAY['Bhelpuri','Spicy puffed rice chaat'],    215,  5.2, 36.0,  6.3, 2.1),
('Sev Puri',                    ARRAY['Sevpuri chaat'],                         250,  5.0, 34.8,  9.8, 2.4),
('Pani Puri',                   ARRAY['Golgappa','Puchka','Fuchka'],            396,  7.2, 64.8, 13.0, 2.6),
('Dahi Puri',                   ARRAY['Dahi golgappa'],                         218,  6.4, 32.5,  7.0, 1.8),
('Aloo Chaat',                  ARRAY['Potato chaat'],                          141,  3.2, 22.4,  4.8, 2.1),
('Kachori',                     ARRAY['Bedmi kachori','Dal kachori'],           378,  8.8, 46.4, 18.4, 2.8),
('Bread Pakoda',                ARRAY['Bread pakora','Bread fritters'],          258,  7.0, 30.8, 12.1, 1.6),
('Medu Vada (Sambhar)',         ARRAY['Vada sambar combo'],                     233, 10.6, 26.8,  9.1, 2.4)

ON CONFLICT DO NOTHING;;
