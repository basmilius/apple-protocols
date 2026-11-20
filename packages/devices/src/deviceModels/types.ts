/** The Apple hardware models known to the lookup. */
export enum DeviceModel {
    Unknown = 0,

    AppleTVGen2 = 1,
    AppleTVGen3 = 2,
    AppleTVHD = 3,
    AppleTV4K = 4,
    AppleTV4KGen2 = 5,
    AppleTV4KGen3 = 6,
    AppleTV4KGen4 = 7,
    AppleTVGen1 = 8,

    HomePod = 10,
    HomePodMini = 11,
    HomePodGen2 = 12,
    HomePodMiniGen2 = 13,

    AirPortExpress = 20,
    AirPortExpressGen2 = 21,
    AirPortExpress80211g = 22,

    HomeView = 30,
    HomeViewWallMounted = 31,

    IMac4_1 = 100,
    IMac4_2 = 101,

    IMac5_1 = 102,
    IMac5_2 = 103,

    IMac6_1 = 104,

    IMac7_1 = 105,

    IMac8_1 = 106,

    IMac9_1 = 107,

    IMac10_1 = 108,

    IMac11_1 = 109,
    IMac11_2 = 110,
    IMac11_3 = 111,

    IMac12_1 = 112,
    IMac12_2 = 113,

    IMac13_1 = 114,
    IMac13_2 = 115,
    IMac13_3 = 116,

    IMac14_1 = 117,
    IMac14_2 = 118,
    IMac14_3 = 119,
    IMac14_4 = 120,

    IMac15_1 = 121,

    IMac16_1 = 122,
    IMac16_2 = 123,

    IMac17_1 = 124,

    IMac18_1 = 125,
    IMac18_2 = 126,
    IMac18_3 = 127,

    IMac19_1 = 128,
    IMac19_2 = 129,

    IMac20_1 = 130,
    IMac20_2 = 131,

    IMac21_1 = 132,
    IMac21_2 = 133,

    IMacPro1_1 = 134,

    Mac13_1 = 135,
    Mac13_2 = 136,

    Mac14_2 = 137,
    Mac14_3 = 138,
    Mac14_5 = 139,
    Mac14_6 = 140,
    Mac14_7 = 141,
    Mac14_8 = 142,
    Mac14_9 = 143,
    Mac14_10 = 144,
    Mac14_12 = 145,
    Mac14_13 = 146,
    Mac14_14 = 147,
    Mac14_15 = 148,

    Mac15_3 = 149,
    Mac15_4 = 150,
    Mac15_5 = 151,
    Mac15_6 = 152,
    Mac15_7 = 153,
    Mac15_8 = 154,
    Mac15_9 = 155,
    Mac15_10 = 156,
    Mac15_11 = 157,
    Mac15_12 = 158,
    Mac15_13 = 159,
    Mac15_14 = 160,

    Mac16_1 = 161,
    Mac16_2 = 162,
    Mac16_3 = 163,
    Mac16_5 = 164,
    Mac16_6 = 165,
    Mac16_7 = 166,
    Mac16_8 = 167,
    Mac16_9 = 168,
    Mac16_10 = 169,
    Mac16_11 = 170,
    Mac16_12 = 171,
    Mac16_13 = 172,

    Mac17_2 = 173,
    Mac17_3 = 174,
    Mac17_4 = 175,
    Mac17_5 = 176,
    Mac17_6 = 177,
    Mac17_7 = 178,
    Mac17_8 = 179,
    Mac17_9 = 180,
    Mac17_10 = 181,
    Mac17_11 = 182,
    Mac17_12 = 183,
    Mac17_13 = 184,
    Mac17_14 = 185,
    Mac17_15 = 186,
    Mac17_16 = 187,

    Mac18_1 = 188,
    Mac18_2 = 189,
    Mac18_5 = 190,

    MacBook1_1 = 191,

    MacBook2_1 = 192,

    MacBook3_1 = 193,

    MacBook4_1 = 194,

    MacBook5_1 = 195,
    MacBook5_2 = 196,

    MacBook6_1 = 197,

    MacBook7_1 = 198,

    MacBook8_1 = 199,

    MacBook9_1 = 200,

    MacBook10_1 = 201,

    MacBookAir1_1 = 202,

    MacBookAir2_1 = 203,

    MacBookAir3_1 = 204,
    MacBookAir3_2 = 205,

    MacBookAir4_1 = 206,
    MacBookAir4_2 = 207,

    MacBookAir5_1 = 208,
    MacBookAir5_2 = 209,

    MacBookAir6_1 = 210,
    MacBookAir6_2 = 211,

    MacBookAir7_1 = 212,
    MacBookAir7_2 = 213,

    MacBookAir8_1 = 214,
    MacBookAir8_2 = 215,

    MacBookAir9_1 = 216,

    MacBookAir10_1 = 217,

    MacBookPro1_1 = 218,
    MacBookPro1_2 = 219,

    MacBookPro2_1 = 220,
    MacBookPro2_2 = 221,

    MacBookPro3_1 = 222,

    MacBookPro4_1 = 223,

    MacBookPro5_1 = 224,
    MacBookPro5_2 = 225,
    MacBookPro5_3 = 226,
    MacBookPro5_4 = 227,
    MacBookPro5_5 = 228,

    MacBookPro6_1 = 229,
    MacBookPro6_2 = 230,

    MacBookPro7_1 = 231,

    MacBookPro8_1 = 232,
    MacBookPro8_2 = 233,
    MacBookPro8_3 = 234,

    MacBookPro9_1 = 235,
    MacBookPro9_2 = 236,

    MacBookPro10_1 = 237,
    MacBookPro10_2 = 238,

    MacBookPro11_1 = 239,
    MacBookPro11_2 = 240,
    MacBookPro11_3 = 241,
    MacBookPro11_4 = 242,
    MacBookPro11_5 = 243,

    MacBookPro12_1 = 244,

    MacBookPro13_1 = 245,
    MacBookPro13_2 = 246,
    MacBookPro13_3 = 247,

    MacBookPro14_1 = 248,
    MacBookPro14_2 = 249,
    MacBookPro14_3 = 250,

    MacBookPro15_1 = 251,
    MacBookPro15_2 = 252,
    MacBookPro15_3 = 253,
    MacBookPro15_4 = 254,

    MacBookPro16_1 = 255,
    MacBookPro16_2 = 256,
    MacBookPro16_3 = 257,
    MacBookPro16_4 = 258,

    MacBookPro17_1 = 259,

    MacBookPro18_1 = 260,
    MacBookPro18_2 = 261,
    MacBookPro18_3 = 262,
    MacBookPro18_4 = 263,

    MacMini1_1 = 264,

    MacMini2_1 = 265,

    MacMini3_1 = 266,

    MacMini4_1 = 267,

    MacMini5_1 = 268,
    MacMini5_2 = 269,
    MacMini5_3 = 270,

    MacMini6_1 = 271,
    MacMini6_2 = 272,

    MacMini7_1 = 273,

    MacMini8_1 = 274,

    MacMini9_1 = 275,

    MacPro1_1 = 276,

    MacPro2_1 = 277,

    MacPro3_1 = 278,

    MacPro4_1 = 279,

    MacPro5_1 = 280,

    MacPro6_1 = 281,

    MacPro7_1 = 282,

    Xserve1_1 = 283,

    Xserve2_1 = 284,

    Xserve3_1 = 285
}

/** The hardware family of a device model. */
export enum DeviceFamily {
    Unknown = 0,
    AppleTV = 1,
    HomePod = 2,
    AirPort = 3,
    HomeView = 4,
    Mac = 5
}

export type ModelEntry = readonly [model: DeviceModel, name: string, ...identifiers: string[]];
