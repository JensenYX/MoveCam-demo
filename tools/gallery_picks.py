"""Selected scenes, held-out cameras and fixed input crops in native pixels."""

GROUPS = {
    'In the hand': [
        ('carton', 'RX_HO3_MC1_0072', 'az090', 'Cracker box', (13, 0, 620)),
        ('drill', 'RX_HO3_MDF1_0417', 'cam2', 'Power drill', (0, 0, 488)),
        ('bottle', 'RX_HO3_SM2_0000', 'az090', 'Mustard bottle', (66, 0, 506)),
        ('mug', 'RX_HO3_SMu4_0144', 'cam2', 'Red mug', (50, 76, 370)),
    ],
    'Full body': [
        ('tennis', 'R1_tennis_cam19', 'az090', 'Tennis swing', (63, 0, 480)),
        ('juggle', 'R1_juggle_cam06', 'az135', 'Juggling', (42, 0, 480)),
        ('bat', 'R1_softball_cam16', 'az090', 'Batting practice', (100, 0, 480)),
        ('stack', 'R1_boxes_cam16', 'az090', 'Stacking boxes', (115, 14, 402)),
    ],
    'Hinges': [
        ('laptop', 'RX_ARC_s06_laptopuse02retake_v4_f0330', 'v3', 'Laptop', (276, 68, 540)),
        ('iron', 'RX_ARC_s08_waffleironuse03_v6_f0210', 'v1', 'Waffle iron', (56, 256, 580)),
        ('notebook', 'RX_ARC_s06_notebookuse02_v8_f0120', 'v1', 'Notebook', (154, 204, 523)),
        ('door', 'RX_ARC_s07_microwaveuse01_v7_f0360', 'v1', 'Microwave', (0, 360, 596)),
    ],
    'Carrying': [
        ('chair', 'RX_BHV_chairblacklift_k1_f0911', 'k2', 'Office chair', (190, 184, 644)),
        ('suitcase', 'RX_BHV_suitcaselift_k2_f0640', 'k1', 'Suitcase', (121, 248, 660)),
        ('mat', 'RX_BHV_yogamathand_k1_f1040', 'k2', 'Rolled mat', (45, 155, 790)),
        ('table', 'RX_BHV_tablesquarelift_k1_f1077', 'k2', 'Square table', (132, 196, 756)),
    ],
    'Tabletop': [
        ('scissors', 'RX_DEX_s02_20200813154848_c5', 'cam1', 'Scissors', (20, 48, 576)),
        ('wood', 'RX_DEX_s02_20200813154526_c5', 'cam1', 'Wood block', (0, 6, 632)),
        ('bowl', 'RX_DEX_s02_20200813153619_c6', 'cam3', 'Red bowl', (20, 0, 554)),
        ('packet', 'RX_DEX_s07_20200928145235_c3', 'cam6', 'Small carton', (56, 90, 470)),
    ],
    'In free fall': [
        ('truck', 'LH_0156', 'az090', 'Toy truck', (18, 27, 604)),
        ('boots', 'LH_0057', 'az090', 'Falling boots', (13, 20, 612)),
        ('seat', 'LH_0036', 'az135', 'Blue container', (36, 36, 592)),
        ('toys', 'LH_0012', 'az060', 'Scattered objects', (0, 0, 640)),
    ],
    'New angles': [
        ('dragon', 'RX_BOP_tudl_000001_008168', 'az090', 'Dragon', (48, 0, 532)),
        ('watering', 'RX_BOP_tudl_000003_001000', 'az090', 'Watering can', (15, 28, 540)),
        ('kitchen', 'RX_BOP_ycbv_000050_000001', 'az090', 'Checkerboard', (0, 0, 640)),
        ('tools', 'RX_BOP_ycbv_000057_000049', 'az090', 'Workbench', (0, 0, 640)),
    ],
    'Camera walks': [
        ('dump', 'RW_UCO_motor_vehicle_136807518110', 'd070', 'Dump truck', (239, 0, 768)),
        ('chairblue', 'RW_UCO_chair_20172687934905', 'd070', 'Plastic chair', (114, 0, 768)),
        ('board', 'R2_skateboard_366_39266_76077_w1', 'az090', 'Skateboard', (55, 1, 936)),
        ('tractor', 'R2_toytruck_190_20494_39385_w1', 'az090', 'Toy tractor', (466, 0, 792)),
    ],
    'Geometry': [
        ('spin', 'LB_DX6_b09_rot360', 'az090', 'Full turn', (140, 203, 255)),
        ('orbiting', 'LB_DX5_b02_arc060', 'az090', 'Camera arc', (83, 186, 304)),
        ('thick', 'LB_DX3_b07_k025', 'az090', 'Thickness', (115, 184, 282)),
        ('air', 'LB_DX2_b02_l050_shOn', 'az090', 'Suspended wedge', (90, 135, 350)),
    ],
    'Appliances': [
        ('capsule', 'RX_ARC_s01_capsulemachineuse02_v8_f0090', 'v6', 'Capsule maker', (175, 315, 380)),
        ('mixer', 'RX_ARC_s01_mixeruse02_v4_f0150', 'v3', 'Stand mixer', (377, 237, 363)),
        ('espresso', 'RX_ARC_s04_espressomachineuse01retake_v4_f0150', 'v3', 'Espresso maker', (225, 250, 480)),
        ('phone', 'RX_ARC_s01_phoneuse01_v3_f0090', 'v1', 'Flip phone', (153, 295, 432)),
    ],
    'Turntables': [
        ('chopper', 'RW_UCO_helicopter_904407492954', 'd040', 'Toy chopper', (178, 0, 768)),
        ('cooker', 'RW_UCO_cooker_5331695869462', 'd040', 'Pressure cooker', (120, 40, 720)),
        ('train', 'R2_toytrain_399_51323_100753_w1', 'az135', 'Toy train', (332, 0, 989)),
        ('toaster', 'R2_toaster_372_41229_82130_w1', 'az090', 'Chrome toaster', (0, 457, 1057)),
    ],
    'Cues & grasp': [
        ('pitcher', 'RX_DEX_s01_20200709145837_c7', 'cam3', 'Blue pitcher', (125, 65, 485)),
        ('brick', 'RX_DEX_s04_20200903113734_c5', 'cam1', 'Foam brick', (150, 110, 450)),
        ('pile', 'LH_0010', 'az090', 'Teapot & shoe', (0, 0, 640)),
        ('unshadowed', 'LB_DX2_b10_l075_shOff', 'az090', 'No-shadow block', (111, 215, 225)),
    ],
}

# Head centres in 192 x 144 preview coordinates at each of the 16 input instants.
HEADS = {
    'tennis': [(116,45),(111,49),(106,54),(102,58),(100,60),(101,62),(103,62),(104,62),
               (104,62),(105,61),(106,58),(111,58),(111,62),(101,63),(85,60),(77,55)],
    'juggle': [(74,54),(78,54),(82,54),(85,54),(86,55),(88,54),(87,53),(86,53),
               (85,51),(86,50),(90,50),(92,50),(97,53),(103,56),(110,59),(117,64),(121,65)],
    'bat': [(122,49),(124,48),(125,48),(126,47),(127,47),(128,46),(128,45),(123,45),
            (119,45),(117,44),(116,44),(114,43),(111,43),(109,45),(107,49),(105,49)],
    'stack': [(98,54),(94,46),(93,43),(96,41),(100,41),(103,41),(106,42),(109,44),
              (111,44),(111,45),(111,45),(111,45),(112,45),(112,45),(111,45),(109,44)],
    'chair': [(91,30),(93,32),(93,34),(91,33),(88,32),(82,32),(72,30),(82,31),
              (91,31),(96,30),(100,30),(105,31),(110,31),(111,32),(103,34),(98,40)],
    'suitcase': [(70,20),(75,18),(78,17),(80,17),(86,16),(90,15),(96,14),(106,14),
                 (115,14),(120,14),(113,14),(104,14),(90,14),(84,14),(77,14),(78,15)],
    'mat': [(92,37),(81,35),(75,33),(71,32),(73,31),(79,29),(84,28),(89,27),
            (96,27),(105,28),(109,30),(110,31),(111,34),(109,34),(98,34),(97,34)],
    'table': [(97,26),(98,26),(100,25),(101,24),(105,25),(107,25),(104,26),(94,28),
              (93,32),(98,32),(102,41),(102,50),(104,51),(101,49),(95,51),(93,51)]
}
