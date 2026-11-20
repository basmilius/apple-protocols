import { DeviceModel, type ModelEntry } from './types';

export const MAC_MODELS: readonly ModelEntry[] = [
    [DeviceModel.IMac4_1, 'iMac (17-inch/20-inch, Early 2006)', 'iMac4,1', 'Mac-F42786C8', 'Mac-F42787C8'],
    [DeviceModel.IMac4_2, 'iMac (17-inch, Mid 2006)', 'iMac4,2', 'Mac-F4218EC8'],

    [DeviceModel.IMac5_1, 'iMac (17-inch/20-inch, Late 2006)', 'iMac5,1', 'Mac-F4228EC8', 'Mac-F42786A9'],
    [DeviceModel.IMac5_2, 'iMac (17-inch, Late 2006, Integrated Graphics)', 'iMac5,2', 'Mac-F4218EC8'],

    [DeviceModel.IMac6_1, 'iMac (24-inch, Late 2006)', 'iMac6,1', 'Mac-F4218FC8'],

    [DeviceModel.IMac7_1, 'iMac (20-inch/24-inch, Mid 2007)', 'iMac7,1', 'Mac-F42386C8', 'Mac-F4238CC8'],

    [DeviceModel.IMac8_1, 'iMac (20-inch/24-inch, Early 2008)', 'iMac8,1', 'Mac-F226BEC8', 'Mac-F227BEC8'],

    [DeviceModel.IMac9_1, 'iMac (20-inch/24-inch, 2009)', 'iMac9,1', 'Mac-F2218EA9', 'Mac-F2218EC8', 'Mac-F2218FA9', 'Mac-F2218FC8'],

    [DeviceModel.IMac10_1, 'iMac (21.5-inch/27-inch, Late 2009)', 'iMac10,1', 'Mac-F2268CC8', 'Mac-F2268DC8'],

    [DeviceModel.IMac11_1, 'iMac (27-inch, Late 2009, Core i5/i7)', 'iMac11,1', 'Mac-F2268DAE'],
    [DeviceModel.IMac11_2, 'iMac (21.5-inch, Mid 2010)', 'iMac11,2', 'Mac-F2238AC8'],
    [DeviceModel.IMac11_3, 'iMac (27-inch, Mid 2010)', 'iMac11,3', 'Mac-F2238BAE'],

    [DeviceModel.IMac12_1, 'iMac (21.5-inch, Mid/Late 2011)', 'iMac12,1', 'Mac-942B5BF58194151B'],
    [DeviceModel.IMac12_2, 'iMac (27-inch, Mid 2011)', 'iMac12,2', 'Mac-942B59F58194171B'],

    [DeviceModel.IMac13_1, 'iMac (21.5-inch, Late 2012)', 'iMac13,1', 'Mac-00BE6ED71E35EB86'],
    [DeviceModel.IMac13_2, 'iMac (27-inch, Late 2012)', 'iMac13,2', 'Mac-FC02E91DDD3FA6A4'],
    [DeviceModel.IMac13_3, 'iMac (21.5-inch, Early 2013)', 'iMac13,3', 'Mac-7DF2A3B5E5D671ED'],

    [DeviceModel.IMac14_1, 'iMac (21.5-inch, Late 2013, Integrated Graphics)', 'iMac14,1', 'Mac-031B6874CF7F642A'],
    [DeviceModel.IMac14_2, 'iMac (27-inch, Late 2013)', 'iMac14,2', 'Mac-27ADBB7B4CEE8E61'],
    [DeviceModel.IMac14_3, 'iMac (21.5-inch, Late 2013, Dedicated Graphics)', 'iMac14,3', 'Mac-77EB7D7DAF985301'],
    [DeviceModel.IMac14_4, 'iMac (21.5-inch, Mid 2014)', 'iMac14,4', 'Mac-81E3E92DD6088272'],

    [DeviceModel.IMac15_1, 'iMac (Retina 5K, 27-inch, Late 2014/Mid 2015)', 'iMac15,1', 'Mac-42FD25EABCABB274', 'Mac-FA842E06C61E91C5'],

    [DeviceModel.IMac16_1, 'iMac (21.5-inch, Late 2015)', 'iMac16,1', 'Mac-A369DDC4E67F1C45'],
    [DeviceModel.IMac16_2, 'iMac (21.5-inch, Late 2015)', 'iMac16,2', 'Mac-FFE5EF870D7BA81A'],

    [DeviceModel.IMac17_1, 'iMac (Retina 5K, 27-inch, Late 2015)', 'iMac17,1', 'Mac-65CE76090165799A', 'Mac-B809C3757DA9BB8D', 'Mac-DB15BD556843C820'],

    [DeviceModel.IMac18_1, 'iMac (21.5-inch, 2017)', 'iMac18,1', 'Mac-4B682C642B45593E'],
    [DeviceModel.IMac18_2, 'iMac (Retina 4K, 21.5-inch, 2017)', 'iMac18,2', 'Mac-77F17D7DA9285301'],
    [DeviceModel.IMac18_3, 'iMac (Retina 5K, 27-inch, 2017)', 'iMac18,3', 'Mac-BE088AF8C5EB4FA2'],

    [DeviceModel.IMac19_1, 'iMac (Retina 5K, 27-inch, 2019)', 'iMac19,1', 'Mac-AA95B1DDAB278B95'],
    [DeviceModel.IMac19_2, 'iMac (Retina 4K, 21.5-inch, 2019)', 'iMac19,2', 'Mac-63001698E7A34814'],

    [DeviceModel.IMac20_1, 'iMac (Retina 5K, 27-inch, 2020)', 'iMac20,1', 'Mac-CFF7D910A743CAAF'],
    [DeviceModel.IMac20_2, 'iMac (Retina 5K, 27-inch, 2020, RX 5700/XT)', 'iMac20,2', 'Mac-AF89B6D9451A490B'],

    [DeviceModel.IMac21_1, 'iMac (24-inch, M1, 2021, Four Ports)', 'iMac21,1', 'J456AP'],
    [DeviceModel.IMac21_2, 'iMac (24-inch, M1, 2021, Two Ports)', 'iMac21,2', 'J457AP'],

    [DeviceModel.IMacPro1_1, 'iMac Pro (Retina 5K, 27-inch, Late 2017)', 'iMacPro1,1', 'Mac-7BA5B2D9E42DDD94'],

    [DeviceModel.Mac13_1, 'Mac Studio (M1 Max)', 'Mac13,1', 'J375cAP'],
    [DeviceModel.Mac13_2, 'Mac Studio (M1 Ultra)', 'Mac13,2', 'J375dAP'],

    [DeviceModel.Mac14_2, 'MacBook Air (M2, 2022)', 'Mac14,2', 'J413AP'],
    [DeviceModel.Mac14_3, 'Mac mini (M2, 2023)', 'Mac14,3', 'J473AP'],
    [DeviceModel.Mac14_5, 'MacBook Pro (14-inch, M2 Max, 2023)', 'Mac14,5', 'J414cAP'],
    [DeviceModel.Mac14_6, 'MacBook Pro (16-inch, M2 Max, 2023)', 'Mac14,6', 'J416cAP'],
    [DeviceModel.Mac14_7, 'MacBook Pro (13-inch, M2, 2022)', 'Mac14,7', 'J493AP'],
    [DeviceModel.Mac14_8, 'Mac Pro (M2 Ultra, 2023)', 'Mac14,8', 'J180dAP'],
    [DeviceModel.Mac14_9, 'MacBook Pro (14-inch, M2 Pro, 2023)', 'Mac14,9', 'J414sAP'],
    [DeviceModel.Mac14_10, 'MacBook Pro (16-inch, M2 Pro, 2023)', 'Mac14,10', 'J416sAP'],
    [DeviceModel.Mac14_12, 'Mac mini (M2 Pro, 2023)', 'Mac14,12', 'J474sAP'],
    [DeviceModel.Mac14_13, 'Mac Studio (M2 Max, 2023)', 'Mac14,13', 'J475cAP'],
    [DeviceModel.Mac14_14, 'Mac Studio (M2 Ultra, 2023)', 'Mac14,14', 'J475dAP'],
    [DeviceModel.Mac14_15, 'MacBook Air (15-inch, M2, 2023)', 'Mac14,15', 'J415AP'],

    [DeviceModel.Mac15_3, 'MacBook Pro (14-inch, M3, Nov 2023)', 'Mac15,3', 'J504AP'],
    [DeviceModel.Mac15_4, 'iMac (24-inch, M3, 2023, Two Ports)', 'Mac15,4', 'J433AP'],
    [DeviceModel.Mac15_5, 'iMac (24-inch, M3, 2023, Four Ports)', 'Mac15,5', 'J434AP'],
    [DeviceModel.Mac15_6, 'MacBook Pro (14-inch, M3 Pro, Nov 2023)', 'Mac15,6', 'J514sAP'],
    [DeviceModel.Mac15_7, 'MacBook Pro (16-inch, M3 Pro, Nov 2023)', 'Mac15,7', 'J516sAP'],
    [DeviceModel.Mac15_8, 'MacBook Pro (14-inch, 16-core M3 Max, Nov 2023)', 'Mac15,8', 'J514cAP'],
    [DeviceModel.Mac15_9, 'MacBook Pro (16-inch, 16-core M3 Max, Nov 2023)', 'Mac15,9', 'J516cAP'],
    [DeviceModel.Mac15_10, 'MacBook Pro (14-inch, 14-core M3 Max, Nov 2023)', 'Mac15,10', 'J514mAP'],
    [DeviceModel.Mac15_11, 'MacBook Pro (16-inch, 14-core M3 Max, Nov 2023)', 'Mac15,11', 'J516mAP'],
    [DeviceModel.Mac15_12, 'MacBook Air (13-inch, M3, 2024)', 'Mac15,12', 'J613AP'],
    [DeviceModel.Mac15_13, 'MacBook Air (15-inch, M3, 2024)', 'Mac15,13', 'J615AP'],
    [DeviceModel.Mac15_14, 'Mac Studio (M3 Ultra, 2025)', 'Mac15,14', 'J575dAP'],

    [DeviceModel.Mac16_1, 'MacBook Pro (14-inch, M4, Nov 2024)', 'Mac16,1', 'J604AP'],
    [DeviceModel.Mac16_2, 'iMac (24-inch, M4, 2024, Two Ports)', 'Mac16,2', 'J623AP'],
    [DeviceModel.Mac16_3, 'iMac (24-inch, M4, 2024, Four Ports)', 'Mac16,3', 'J624AP'],
    [DeviceModel.Mac16_5, 'MacBook Pro (16-inch, M4 Max, Nov 2024)', 'Mac16,5', 'J616cAP'],
    [DeviceModel.Mac16_6, 'MacBook Pro (14-inch, M4 Max, Nov 2024)', 'Mac16,6', 'J614cAP'],
    [DeviceModel.Mac16_7, 'MacBook Pro (16-inch, M4 Pro, Nov 2024)', 'Mac16,7', 'J616sAP'],
    [DeviceModel.Mac16_8, 'MacBook Pro (14-inch, M4 Pro, Nov 2024)', 'Mac16,8', 'J614sAP'],
    [DeviceModel.Mac16_9, 'Mac Studio (M4 Max, 2025)', 'Mac16,9', 'J575cAP'],
    [DeviceModel.Mac16_10, 'Mac mini (M4, 2024)', 'Mac16,10', 'J773gAP'],
    [DeviceModel.Mac16_11, 'Mac mini (M4 Pro, 2024)', 'Mac16,11', 'J773sAP'],
    [DeviceModel.Mac16_12, 'MacBook Air (13-inch, M4, 2025)', 'Mac16,12', 'J713AP'],
    [DeviceModel.Mac16_13, 'MacBook Air (15-inch, M4, 2025)', 'Mac16,13', 'J715AP'],

    [DeviceModel.Mac17_2, 'MacBook Pro 14-inch (M5)', 'Mac17,2', 'J704AP'],
    [DeviceModel.Mac17_3, 'MacBook Air (13-inch, M5)', 'Mac17,3', 'J813AP'],
    [DeviceModel.Mac17_4, 'MacBook Air (15-inch, M5)', 'Mac17,4', 'J815AP'],
    [DeviceModel.Mac17_5, 'MacBook Neo (A18 Pro, 2026)', 'Mac17,5', 'J700AP'],
    [DeviceModel.Mac17_6, 'MacBook Pro (16-inch, M5 Max)', 'Mac17,6', 'J716cAP'],
    [DeviceModel.Mac17_7, 'MacBook Pro (14-inch, M5 Max)', 'Mac17,7', 'J714cAP'],
    [DeviceModel.Mac17_8, 'MacBook Pro (16-inch, M5 Pro)', 'Mac17,8', 'J716sAP'],
    [DeviceModel.Mac17_9, 'MacBook Pro (14-inch, M5 Pro)', 'Mac17,9', 'J714sAP'],
    [DeviceModel.Mac17_10, 'MacBook Pro (16-inch PROLED XDR, M5 Max)', 'Mac17,10', 'K116cAP'],
    [DeviceModel.Mac17_11, 'MacBook Pro (14-inch PROLED XDR, M5 Max)', 'Mac17,11', 'K114cAP'],
    [DeviceModel.Mac17_12, 'MacBook Pro (16-inch PROLED XDR, M5 Pro)', 'Mac17,12', 'K116sAP'],
    [DeviceModel.Mac17_13, 'MacBook Pro (14-inch PROLED XDR, M5 Pro)', 'Mac17,13', 'K114sAP'],
    [DeviceModel.Mac17_14, 'Mac Studio (M5 Max)', 'Mac17,14', 'J775cAP'],
    [DeviceModel.Mac17_15, 'Mac Studio (M5 Ultra)', 'Mac17,15', 'J775dAP'],
    [DeviceModel.Mac17_16, 'Mac mini (M5 Pro)', 'Mac17,16', 'J873sAP'],

    [DeviceModel.Mac18_1, 'MacBook Pro (14-inch, M6, 2026)', 'Mac18,1', 'J804AP'],
    [DeviceModel.Mac18_2, 'iMac (24-inch, M6, 2026)', 'Mac18,2', 'J833ctAP'],
    [DeviceModel.Mac18_5, 'Mac mini (M6)', 'Mac18,5', 'J873gAP'],

    [DeviceModel.MacBook1_1, 'MacBook (13-inch, Mid 2006)', 'MacBook1,1', 'Mac-F4208CC8'],

    [DeviceModel.MacBook2_1, 'MacBook (13-inch, Late 2006/Mid 2007)', 'MacBook2,1', 'Mac-F4208CA9', 'Mac-F4208CAA'],

    [DeviceModel.MacBook3_1, 'MacBook (13-inch, Late 2007)', 'MacBook3,1', 'Mac-F22788C8'],

    [DeviceModel.MacBook4_1, 'MacBook (13-inch, Early/Late 2008)', 'MacBook4,1', 'Mac-F22788A9'],

    [DeviceModel.MacBook5_1, 'MacBook (13-inch, Aluminum, Late 2008)', 'MacBook5,1', 'Mac-F42D89A9', 'Mac-F42D89C8'],
    [DeviceModel.MacBook5_2, 'MacBook (13-inch, Early/Mid 2009)', 'MacBook5,2', 'Mac-F22788AA'],

    [DeviceModel.MacBook6_1, 'MacBook (13-inch, Late 2009)', 'MacBook6,1', 'Mac-F22C8AC8'],

    [DeviceModel.MacBook7_1, 'MacBook (13-inch, Mid 2010)', 'MacBook7,1', 'Mac-F22C89C8'],

    [DeviceModel.MacBook8_1, 'MacBook (Retina, 12-inch, Early 2015)', 'MacBook8,1', 'Mac-BE0E8AC46FE800CC'],

    [DeviceModel.MacBook9_1, 'MacBook (Retina, 12-inch, Early 2016)', 'MacBook9,1', 'Mac-9AE82516C7C6B903'],

    [DeviceModel.MacBook10_1, 'MacBook (Retina, 12-inch, 2017)', 'MacBook10,1', 'Mac-EE2EBD4B90B839A8'],

    [DeviceModel.MacBookAir1_1, 'MacBook Air (Early 2008)', 'MacBookAir1,1', 'Mac-F42C8CC8'],

    [DeviceModel.MacBookAir2_1, 'MacBook Air (Late 2008/Mid 2009)', 'MacBookAir2,1', 'Mac-F42D88C8'],

    [DeviceModel.MacBookAir3_1, 'MacBook Air (11-inch, Late 2010)', 'MacBookAir3,1', 'Mac-942452F5819B1C1B'],
    [DeviceModel.MacBookAir3_2, 'MacBook Air (13-inch, Late 2010)', 'MacBookAir3,2', 'Mac-942C5DF58193131B'],

    [DeviceModel.MacBookAir4_1, 'MacBook Air (11-inch, Mid 2011)', 'MacBookAir4,1', 'Mac-C08A6BB70A942AC2'],
    [DeviceModel.MacBookAir4_2, 'MacBook Air (13-inch, Mid 2011)', 'MacBookAir4,2', 'Mac-742912EFDBEE19B3'],

    [DeviceModel.MacBookAir5_1, 'MacBook Air (11-inch, Mid 2012)', 'MacBookAir5,1', 'Mac-66F35F19FE2A0D05'],
    [DeviceModel.MacBookAir5_2, 'MacBook Air (13-inch, Mid 2012)', 'MacBookAir5,2', 'Mac-2E6FAB96566FE58C'],

    [DeviceModel.MacBookAir6_1, 'MacBook Air (11-inch, Mid 2013/Early 2014)', 'MacBookAir6,1', 'Mac-35C1E88140C3E6CF'],
    [DeviceModel.MacBookAir6_2, 'MacBook Air (13-inch, Mid 2013/Early 2014)', 'MacBookAir6,2', 'Mac-7DF21CB3ED6977E5'],

    [DeviceModel.MacBookAir7_1, 'MacBook Air (11-inch, Early 2015)', 'MacBookAir7,1', 'Mac-9F18E312C5C2BF0B'],
    [DeviceModel.MacBookAir7_2, 'MacBook Air (13-inch, 2015/2017)', 'MacBookAir7,2', 'Mac-937CB26E2E02BB01'],

    [DeviceModel.MacBookAir8_1, 'MacBook Air (Retina, 13-inch, 2018)', 'MacBookAir8,1', 'Mac-827FAC58A8FDFA22'],
    [DeviceModel.MacBookAir8_2, 'MacBook Air (Retina, 13-inch, 2019)', 'MacBookAir8,2', 'Mac-226CB3C6A851A671'],

    [DeviceModel.MacBookAir9_1, 'MacBook Air (Retina, 13-inch, 2020)', 'MacBookAir9,1', 'Mac-0CFF9C7C2B63DF8D'],

    [DeviceModel.MacBookAir10_1, 'MacBook Air (M1, 2020)', 'MacBookAir10,1', 'J313AP'],

    [DeviceModel.MacBookPro1_1, 'MacBook Pro (15-inch, Early 2006)', 'MacBookPro1,1', 'Mac-F425BEC8'],
    [DeviceModel.MacBookPro1_2, 'MacBook Pro (17-inch, Early 2006)', 'MacBookPro1,2', 'Mac-F42DBEC8'],

    [DeviceModel.MacBookPro2_1, 'MacBook Pro (17-inch, Late 2006)', 'MacBookPro2,1', 'Mac-F42189C8'],
    [DeviceModel.MacBookPro2_2, 'MacBook Pro (15-inch, Late 2006)', 'MacBookPro2,2', 'Mac-F42187C8'],

    [DeviceModel.MacBookPro3_1, 'MacBook Pro (15-inch/17-inch, Mid/Late 2007)', 'MacBookPro3,1', 'Mac-F42388C8', 'Mac-F4238BC8'],

    [DeviceModel.MacBookPro4_1, 'MacBook Pro (15-inch/17-inch, Early 2008)', 'MacBookPro4,1', 'Mac-F42C86C8', 'Mac-F42C89C8'],

    [DeviceModel.MacBookPro5_1, 'MacBook Pro (15-inch, Late 2008/Early 2009)', 'MacBookPro5,1', 'Mac-F42D86A9', 'Mac-F42D86C8'],
    [DeviceModel.MacBookPro5_2, 'MacBook Pro (17-inch, Early/Mid 2009)', 'MacBookPro5,2', 'Mac-F2268EC8'],
    [DeviceModel.MacBookPro5_3, 'MacBook Pro (15-inch, Mid 2009, Dedicated Graphics)', 'MacBookPro5,3', 'Mac-F22587C8'],
    [DeviceModel.MacBookPro5_4, 'MacBook Pro (15-inch, Mid 2009, Integrated Graphics)', 'MacBookPro5,4', 'Mac-F22587A1'],
    [DeviceModel.MacBookPro5_5, 'MacBook Pro (13-inch, Mid 2009)', 'MacBookPro5,5', 'Mac-F2268AC8'],

    [DeviceModel.MacBookPro6_1, 'MacBook Pro (17-inch, Mid 2010)', 'MacBookPro6,1', 'Mac-F22589C8'],
    [DeviceModel.MacBookPro6_2, 'MacBook Pro (15-inch, Mid 2010)', 'MacBookPro6,2', 'Mac-F22586C8'],

    [DeviceModel.MacBookPro7_1, 'MacBook Pro (13-inch, Mid 2010)', 'MacBookPro7,1', 'Mac-F222BEC8'],

    [DeviceModel.MacBookPro8_1, 'MacBook Pro (13-inch, Early/Late 2011)', 'MacBookPro8,1', 'Mac-94245B3640C91C81'],
    [DeviceModel.MacBookPro8_2, 'MacBook Pro (15-inch, Early/Late 2011)', 'MacBookPro8,2', 'Mac-94245A3940C91C80'],
    [DeviceModel.MacBookPro8_3, 'MacBook Pro (17-inch, Early/Late 2011)', 'MacBookPro8,3', 'Mac-942459F5819B171B'],

    [DeviceModel.MacBookPro9_1, 'MacBook Pro (15-inch, Mid 2012)', 'MacBookPro9,1', 'Mac-4B7AC7E43945597E'],
    [DeviceModel.MacBookPro9_2, 'MacBook Pro (13-inch, Mid 2012)', 'MacBookPro9,2', 'Mac-6F01561E16C75D06'],

    [DeviceModel.MacBookPro10_1, 'MacBook Pro (Retina, 15-inch, Mid 2012/Early 2013)', 'MacBookPro10,1', 'Mac-C3EC7CD22292981F'],
    [DeviceModel.MacBookPro10_2, 'MacBook Pro (Retina, 13-inch, Late 2012/Early 2013)', 'MacBookPro10,2', 'Mac-AFD8A9D944EA4843'],

    [DeviceModel.MacBookPro11_1, 'MacBook Pro (Retina, 13-inch, Late 2013/Mid 2014)', 'MacBookPro11,1', 'Mac-189A3D4F975D5FFC'],
    [DeviceModel.MacBookPro11_2, 'MacBook Pro (Retina, 15-inch, Late 2013/Mid 2014, Integrated Graphics)', 'MacBookPro11,2', 'Mac-3CBD00234E554E41'],
    [DeviceModel.MacBookPro11_3, 'MacBook Pro (Retina, 15-inch, Late 2013/Mid 2014, Dedicated Graphics)', 'MacBookPro11,3', 'Mac-2BD1B31983FE1663'],
    [DeviceModel.MacBookPro11_4, 'MacBook Pro (Retina, 15-inch, Mid 2015, Integrated graphics)', 'MacBookPro11,4', 'Mac-06F11FD93F0323C5'],
    [DeviceModel.MacBookPro11_5, 'MacBook Pro (Retina, 15-inch, Mid 2015, Dedicated graphics)', 'MacBookPro11,5', 'Mac-06F11F11946D27C5'],

    [DeviceModel.MacBookPro12_1, 'MacBook Pro (Retina, 13-inch, Early 2015)', 'MacBookPro12,1', 'Mac-E43C1C25D4880AD6'],

    [DeviceModel.MacBookPro13_1, 'MacBook Pro (13-inch, 2016, Two Thunderbolt 3 ports)', 'MacBookPro13,1', 'Mac-473D31EABEB93F9B'],
    [DeviceModel.MacBookPro13_2, 'MacBook Pro (13-inch, 2016, Four Thunderbolt 3 ports)', 'MacBookPro13,2', 'Mac-66E35819EE2D0D05'],
    [DeviceModel.MacBookPro13_3, 'MacBook Pro (15-inch, 2016)', 'MacBookPro13,3', 'Mac-A5C67F76ED83108C'],

    [DeviceModel.MacBookPro14_1, 'MacBook Pro (13-inch, 2017, Two Thunderbolt 3 ports)', 'MacBookPro14,1', 'Mac-B4831CEBD52A0C4C'],
    [DeviceModel.MacBookPro14_2, 'MacBook Pro (13-inch, 2017, Four Thunderbolt 3 ports)', 'MacBookPro14,2', 'Mac-CAD6701F7CEA0921'],
    [DeviceModel.MacBookPro14_3, 'MacBook Pro (15-inch, 2017)', 'MacBookPro14,3', 'Mac-551B86E5744E2388'],

    [DeviceModel.MacBookPro15_1, 'MacBook Pro (15-inch, 2018/2019)', 'MacBookPro15,1', 'Mac-937A206F2EE63C01'],
    [DeviceModel.MacBookPro15_2, 'MacBook Pro (13-inch, 2018/2019, Four Thunderbolt 3 Ports)', 'MacBookPro15,2', 'Mac-827FB448E656EC26'],
    [DeviceModel.MacBookPro15_3, 'MacBook Pro (15-inch, 2018/2019, Radeon Pro Vega Graphics)', 'MacBookPro15,3', 'Mac-1E7E29AD0135F9BC'],
    [DeviceModel.MacBookPro15_4, 'MacBook Pro (13-inch, 2019, Two Thunderbolt 3 ports)', 'MacBookPro15,4', 'Mac-53FDB3D8DB8CA971'],

    [DeviceModel.MacBookPro16_1, 'MacBook Pro (16-inch, 2019)', 'MacBookPro16,1', 'Mac-E1008331FDC96864'],
    [DeviceModel.MacBookPro16_2, 'MacBook Pro (13-inch, 2020, Four Thunderbolt 3 ports)', 'MacBookPro16,2', 'Mac-5F9802EFE386AA28'],
    [DeviceModel.MacBookPro16_3, 'MacBook Pro (13-inch, 2020, Two Thunderbolt 3 ports)', 'MacBookPro16,3', 'Mac-E7203C0F68AA0004'],
    [DeviceModel.MacBookPro16_4, 'MacBook Pro (16-inch, 2019, Radeon Pro 5600M Graphics)', 'MacBookPro16,4', 'Mac-A61BADE1FDAD7B05'],

    [DeviceModel.MacBookPro17_1, 'MacBook Pro (13-inch, M1, 2020)', 'MacBookPro17,1', 'J293AP'],

    [DeviceModel.MacBookPro18_1, 'MacBook Pro (16-inch, M1 Pro, 2021)', 'MacBookPro18,1', 'J316sAP'],
    [DeviceModel.MacBookPro18_2, 'MacBook Pro (16-inch, M1 Max, 2021)', 'MacBookPro18,2', 'J316cAP'],
    [DeviceModel.MacBookPro18_3, 'MacBook Pro (14-inch, M1 Pro, 2021)', 'MacBookPro18,3', 'J314sAP'],
    [DeviceModel.MacBookPro18_4, 'MacBook Pro (14-inch, M1 Max, 2021)', 'MacBookPro18,4', 'J314cAP'],

    [DeviceModel.MacMini1_1, 'Mac mini (Early/Late 2006)', 'Macmini1,1', 'Mac-F4208EC8'],

    [DeviceModel.MacMini2_1, 'Mac mini (Mid 2007)', 'Macmini2,1', 'Mac-F4208EAA'],

    [DeviceModel.MacMini3_1, 'Mac mini (Early/Late 2009)', 'Macmini3,1', 'Mac-F22C86C8'],

    [DeviceModel.MacMini4_1, 'Mac mini (Mid 2010)', 'Macmini4,1', 'Mac-F2208EC8'],

    [DeviceModel.MacMini5_1, 'Mac mini (Mid 2011, Integrated graphics)', 'Macmini5,1', 'Mac-8ED6AF5B48C039E1'],
    [DeviceModel.MacMini5_2, 'Mac mini (Mid 2011, Dedicated graphics)', 'Macmini5,2', 'Mac-4BC72D62AD45599E'],
    [DeviceModel.MacMini5_3, 'Mac mini (Mid 2011, Server)', 'Macmini5,3', 'Mac-7BA5B2794B2CDB12'],

    [DeviceModel.MacMini6_1, 'Mac mini (Late 2012, Core i5)', 'Macmini6,1', 'Mac-031AEE4D24BFF0B1'],
    [DeviceModel.MacMini6_2, 'Mac mini (Late 2012, Core i7)', 'Macmini6,2', 'Mac-F65AE981FFA204ED'],

    [DeviceModel.MacMini7_1, 'Mac mini (Late 2014)', 'Macmini7,1', 'Mac-35C5E08120C7EEAF'],

    [DeviceModel.MacMini8_1, 'Mac mini (Late 2018)', 'Macmini8,1', 'Mac-7BA5B2DFE22DDD8C'],

    [DeviceModel.MacMini9_1, 'Mac mini (M1, Late 2020)', 'Macmini9,1', 'J274AP'],

    [DeviceModel.MacPro1_1, 'Mac Pro (Mid 2006)', 'MacPro1,1', 'Mac-F4208DC8'],

    [DeviceModel.MacPro2_1, 'Mac Pro (Early 2007)', 'MacPro2,1', 'Mac-F4208DA9'],

    [DeviceModel.MacPro3_1, 'Mac Pro (Early 2008)', 'MacPro3,1', 'Mac-F42C88C8'],

    [DeviceModel.MacPro4_1, 'Mac Pro (Early 2009)', 'MacPro4,1', 'Mac-F221BEC8'],

    [DeviceModel.MacPro5_1, 'Mac Pro (2010/2012)', 'MacPro5,1', 'Mac-F221BEC8'],

    [DeviceModel.MacPro6_1, 'Mac Pro (Late 2013)', 'MacPro6,1', 'Mac-F60DEB81FF30ACF6'],

    [DeviceModel.MacPro7_1, 'Mac Pro (2019)', 'MacPro7,1', 'Mac-27AD2F918AE68F61'],

    [DeviceModel.Xserve1_1, 'Xserve (Late 2006)', 'Xserve1,1', 'Mac-F4208AC8'],

    [DeviceModel.Xserve2_1, 'Xserve (Early 2008)', 'Xserve2,1', 'Mac-F42289C8'],

    [DeviceModel.Xserve3_1, 'Xserve (Early 2009)', 'Xserve3,1', 'Mac-F223BEC8']
];
