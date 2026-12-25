const indianCities: Record<string, readonly string[]> = {
  'Andaman and Nicobar Islands': ['Sri Vijaya Puram', 'Port Blair'],
  'Andhra Pradesh': ['Guntur', 'Kakinada', 'Kurnool', 'Nellore', 'Tirupati', 'Vijayawada', 'Visakhapatnam'],
  'Arunachal Pradesh': ['Itanagar', 'Naharlagun', 'Pasighat'],
  Assam: ['Dibrugarh', 'Guwahati', 'Jorhat', 'Silchar', 'Tezpur'],
  Bihar: ['Bhagalpur', 'Darbhanga', 'Gaya', 'Muzaffarpur', 'Patna'],
  Chandigarh: ['Chandigarh'],
  Chhattisgarh: ['Bilaspur', 'Durg', 'Korba', 'Raipur'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Daman', 'Diu', 'Silvassa'],
  Delhi: ['Delhi', 'New Delhi'],
  Goa: ['Mapusa', 'Margao', 'Panaji', 'Vasco da Gama'],
  Gujarat: ['Ahmedabad', 'Bhavnagar', 'Gandhinagar', 'Rajkot', 'Surat', 'Vadodara'],
  Haryana: ['Ambala', 'Faridabad', 'Gurugram', 'Hisar', 'Karnal', 'Panipat', 'Rohtak'],
  'Himachal Pradesh': ['Dharamshala', 'Mandi', 'Shimla', 'Solan'],
  'Jammu and Kashmir': ['Anantnag', 'Jammu', 'Srinagar'],
  Jharkhand: ['Bokaro', 'Dhanbad', 'Jamshedpur', 'Ranchi'],
  Karnataka: ['Belagavi', 'Bengaluru', 'Hubballi', 'Mangaluru', 'Mysuru', 'Shivamogga', 'Udupi'],
  Kerala: ['Alappuzha', 'Kannur', 'Kochi', 'Kollam', 'Kottayam', 'Kozhikode', 'Thiruvananthapuram', 'Thrissur'],
  Ladakh: ['Kargil', 'Leh'],
  Lakshadweep: ['Kavaratti'],
  'Madhya Pradesh': ['Bhopal', 'Gwalior', 'Indore', 'Jabalpur', 'Ujjain'],
  Maharashtra: ['Amravati', 'Chhatrapati Sambhajinagar', 'Kolhapur', 'Mumbai', 'Nagpur', 'Nashik', 'Navi Mumbai', 'Pune', 'Solapur', 'Thane'],
  Manipur: ['Imphal', 'Thoubal'],
  Meghalaya: ['Shillong', 'Tura'],
  Mizoram: ['Aizawl', 'Lunglei'],
  Nagaland: ['Dimapur', 'Kohima'],
  Odisha: ['Berhampur', 'Bhubaneswar', 'Cuttack', 'Rourkela', 'Sambalpur'],
  Puducherry: ['Karaikal', 'Puducherry'],
  Punjab: ['Amritsar', 'Bathinda', 'Jalandhar', 'Ludhiana', 'Mohali', 'Patiala'],
  Rajasthan: ['Ajmer', 'Bikaner', 'Jaipur', 'Jodhpur', 'Kota', 'Udaipur'],
  Sikkim: ['Gangtok', 'Namchi'],
  'Tamil Nadu': ['Chennai', 'Coimbatore', 'Madurai', 'Salem', 'Tiruchirappalli', 'Tirunelveli', 'Tiruppur', 'Vellore'],
  Telangana: ['Hyderabad', 'Karimnagar', 'Khammam', 'Nizamabad', 'Warangal'],
  Tripura: ['Agartala', 'Udaipur'],
  'Uttar Pradesh': ['Agra', 'Aligarh', 'Bareilly', 'Ghaziabad', 'Gorakhpur', 'Kanpur', 'Lucknow', 'Meerut', 'Noida', 'Prayagraj', 'Varanasi'],
  Uttarakhand: ['Dehradun', 'Haldwani', 'Haridwar', 'Roorkee'],
  'West Bengal': ['Asansol', 'Durgapur', 'Howrah', 'Kolkata', 'Siliguri'],
}

export const states = Object.keys(indianCities)
const allCities = [...new Set(Object.values(indianCities).flat())].sort()
export const citiesFor = (state: string) =>
  !state ? allCities : Object.hasOwn(indianCities, state) ? indianCities[state] : []
export const locations = [...new Set([...allCities, ...states])].sort()
export const countries = ['India', 'Australia', 'Bangladesh', 'Canada', 'Germany', 'Nepal', 'Singapore', 'Sri Lanka', 'United Arab Emirates', 'United Kingdom', 'United States']
export const qualifications = [
  'Class 10', 'Class 12', 'ITI', 'Diploma', 'BA', 'BBA', 'BCA', 'BCom',
  'BEd', 'BE', 'BSc', 'BTech', 'LLB', 'MBBS',
  'MA', 'MBA', 'MCA', 'MCom', 'MEd', 'MSc', 'MTech',
  'Postgraduate diploma', 'PhD', 'Professional certification',
]
export const languages = [
  'Assamese', 'Bengali', 'English', 'Gujarati', 'Hindi', 'Kannada', 'Kashmiri',
  'Konkani', 'Malayalam', 'Marathi', 'Nepali', 'Odia', 'Punjabi', 'Sanskrit',
  'Sindhi', 'Tamil', 'Telugu', 'Urdu', 'Other',
]
export const skills = [
  'Accounting', 'Adobe Photoshop', 'Amazon Web Services', 'Android Development',
  'Angular', 'AutoCAD', 'Bookkeeping', 'Brand Management', 'Business Analysis',
  'Canva', 'C', 'C#', 'C++', 'Communication', 'Content Writing', 'Copywriting',
  'Customer Service', 'Cybersecurity', 'Data Analysis', 'Data Entry', 'Data Science',
  'Database Management', 'Digital Marketing', 'E-commerce', 'Email Marketing',
  'English Communication', 'Financial Analysis', 'Figma', 'Git', 'Graphic Design',
  'HTML/CSS', 'Java', 'JavaScript', 'Leadership', 'Machine Learning',
  'Microsoft Excel', 'Microsoft Office', 'Node.js', 'Payroll', 'Photography',
  'Power BI', 'Presentation Skills', 'Project Management', 'Python', 'Recruitment',
  'Research', 'Sales', 'Search Engine Optimization', 'Social Media Marketing',
  'SQL', 'Tally', 'Teaching', 'Team Management', 'UI/UX Design', 'Video Editing',
  'WordPress', 'Writing',
]
export const currencies = [...new Set(['INR', ...Intl.supportedValuesOf('currency')])]
export const timeZones = [...new Set(['Asia/Kolkata', 'UTC', ...Intl.supportedValuesOf('timeZone')])]
