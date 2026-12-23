// Field names and fixed questions mirror ThinkersNewApp/routes/newProfile.js.
// Templates supply missing owner fields and the first item of a new list.
// Visitor views must only render the values returned by the privacy filters.
export type Fields = Record<string, unknown>;
export const profileTemplates: Record<string, Fields> = {
  overview: {
    aboutUser: '',
    testimonials: '',
  },
  personalInfo: {
    contact: {
      countryCode: '',
      phone: '',
      email: '',
    },
    currentAddress: {
      streetAddress: '',
      country: '',
      state: '',
      city: '',
      postalCode: '',
    },
    permanentAddress: {
      streetAddress: '',
      country: '',
      state: '',
      city: '',
      postalCode: '',
    },
    education: {
      school: [
        {
          schoolName: '',
          city: '',
          passedYear: '',
        },
      ],
      graduation: [
        {
          degree: '',
          university: '',
          graduationYear: '',
        },
      ],
    },
  },
  professionalInfo: {
    areaOfInterest: '',
    customAreaOfInterest: '',
    investmentRange: '',
    contentCreator: {
      contentType: [],
      aboutJourney: [
        {
          query: 'Your Journey as a Creator: Tell Us What Drives You',
          ans: '',
        },
        {
          query: 'Made with Heart: What You Create and Why It Matters',
          ans: '',
        },
        {
          query: 'Behind the Scenes: Your Life as a Creator',
          ans: '',
        },
      ],
    },
    totalExp: '',
    currentCompany: {
      currentCompanyName: '',
      designation: '',
    },
    previousCompany: [
      {
        previousCompanyName: '',
        designation: '',
      },
    ],
    socialLink: [],
  },
  entrepreneurStartup: {
    industry: '',
    customIndustry: '',
    sector: '',
    customSector: '',
    representativeName: '',
    representativeDesignation: '',
    representativeMobile: '',
    representativeEmail: '',
    representativeDIN: '',
    entity: [
      {
        entityName: '',
        entityLogo: '',
        entityDPIIT: '',
        entityNature: '',
        customEntityNature: '',
        entityCIN: '',
        entityRegistrationDate: '',
        entityPAN: '',
        entityAddress: '',
        entityWeb: '',
      },
    ],
  },
  productProcessInfo: {
    productInfo: [
      {
        productTitle: '',
        productDiscription: '',
        pitchDeck: '',
        projection: '',
        aboutProduct: [
          {
            query: 'What is the problem you are solving?',
            ans: '',
          },
          {
            query: 'Problem solving statement?',
            ans: '',
          },
          {
            query: 'Present status and future planning?',
            ans: '',
          },
          {
            query: 'What is your unique selling point?',
            ans: '',
          },
          {
            query: 'What is your target & custom segment?',
            ans: '',
          },
          {
            query: 'What is market size of the opportunity?',
            ans: '',
          },
          {
            query: 'What is your mission & vision?',
            ans: '',
          },
          {
            query: 'How do you aim to scale-up?',
            ans: '',
          },
          {
            query: 'What will be revenue model?',
            ans: '',
          },
          {
            query: 'Who are your key competitors?',
            ans: '',
          },
          {
            query: 'What is your Roadmap?',
            ans: '',
          },
        ],
      },
    ],
  },
  capitalRaiseOverview: {
    capitalRaise: [
      {
        capitalQuery: 'Affiliated with an incubator?',
        ans: '',
      },
      {
        capitalQuery: 'Collaboration with an Entity?',
        ans: '',
      },
      {
        capitalQuery: 'How much funding are you seeking?',
        ans: '',
      },
    ],
  },
  investmentOverview: {
    investorPhilosophy: '',
    typeOfInvestor: '',
    customTypeOfInvestor: '',
    investmentFocus: '',
    customInvestmentFocus: '',
    investmentSector: '',
    customInvestmentSector: '',
    investmentCapacity: '',
    investmentStage: '',
    customInvestmentStage: '',
    investmentExp: '',
    geographicInterest: '',
    customGeographicTnterest: '',
    availability: '',
    communicationMode: [],
    queryAns: '',
  },
  investorInfo: {
    founderInfo: {
      founderName: '',
      founderDesignation: '',
      founderMobile: '',
      professionalEmail: '',
      founderDIN: '',
    },
    companyInfo: [
      {
        companyName: '',
        companyLogo: '',
        companyNature: '',
        customCompanyNature: '',
        companyPortfolio: '',
        companyIndustry: '',
        customCompanyIndustry: '',
        companySector: '',
        customCompanySector: '',
        companyCIN: '',
        registrationDate: '',
        companyPAN: '',
        companyAddress: '',
        companyWeb: '',
      },
    ],
  },
  researcherInfo: {
    researcherPhilosophy: '',
    professionalTitle: '',
    specialization: '',
    researcherExp: '',
    researcherIds: [],
    researchDomains: [],
    projectStudies: [],
    methodology: '',
    researchMotivation: [
      {
        query: 'What derives your Research?',
        ans: '',
      },
      {
        query: 'What problems you aim to solve?',
        ans: '',
      },
      {
        query: 'How you define impact or success?',
        ans: '',
      },
      {
        query: 'Award or recognition ?',
        ans: '',
      },
    ],
    collaborationAvailability: {
      isOpen: '',
      areas: [],
      availabilityMentorship: '',
      willingOfParticipation: '',
      willingToContribute: '',
    },
    patents: [
      {
        patentTitle: '',
        patentNumber: '',
        countryOfFiling: '',
        patentType: '',
        customPatentType: '',
        status: '',
        timeLine: {
          filingDate: '',
          grantDate: '',
          expiryDate: '',
        },
        inventorShip: {
          leadInventorName: '',
          coInventors: [],
          affiliatedInstitutions: [],
        },
        patentSummary: {
          abstract: '',
          problemSolved: '',
          applicationArea: '',
        },
      },
    ],
    copyRights: [
      {
        titleOfWork: '',
        typeOfWork: [],
        customType: '',
        authorShip: {
          authorName: '',
          coAuthors: [],
          affiliatedInstitutions: [],
          ownershipType: '',
        },
        copyrightRegistration: {
          status: '',
          registrationNumber: '',
          registrationCountry: '',
          registrationDate: '',
        },
      },
    ],
    trademarks: [
      {
        name: '',
        symbol: '',
        type: '',
        customType: '',
        registrationNumber: '',
        registrationCountry: '',
        timeLine: {
          filingDate: '',
          grantDate: '',
          expiryDate: '',
        },
        status: '',
        ownerName: '',
        organization: '',
        role: '',
        summary: [
          {
            query: 'What the trademark represents?',
            ans: '',
          },
          {
            query: 'Where and how it is used?',
            ans: '',
          },
          {
            query: 'Its significance to the brand or product?',
            ans: '',
          },
        ],
      },
    ],
    futureGoal: '',
  },
};

export const isRecord = (value: unknown): value is Fields =>
  !!value && typeof value === 'object' && !Array.isArray(value);
const captions: Record<string, string> = {
  aboutUser: 'About',
  socialLink: 'Social link',
  researcherIds: 'Research identifier',
  researchDomains: 'Research domain',
  projectStudies: 'Project or study',
  previousCompany: 'Previous company',
  productInfo: 'Product or process',
  productDiscription: 'Product description',
  entity: 'Entity',
  companyInfo: 'Company',
  school: 'School',
  graduation: 'Graduation',
  contentType: 'Content type',
  researcherExp: 'Research experience',
  investmentExp: 'Investment experience',
  totalExp: 'Total experience',
  companyWeb: 'Company website',
  entityWeb: 'Entity website',
  communicationMode: 'Communication method',
  copyRights: 'Copyright',
  trademarks: 'Trademark',
  patents: 'Patent',
  customGeographicTnterest: 'Other geographic interest',
  projection: 'Financial projection',
  pitchDeck: 'Pitch deck',
  entityLogo: 'Entity logo',
  companyLogo: 'Company logo',
  countryCode: 'Country code',
  ans: 'Answer',
};
export function caption(key: string) {
  return (
    captions[key] ||
    key
      .replace(/([a-z])([A-Z])/g, '$1 $2')
      .replace(/^./, ch => ch.toUpperCase())
  );
}
export function entryFor(key: string, template: unknown) {
  if (key === 'socialLink' || key === 'researcherIds')
    return { type: '', value: '' };
  return Array.isArray(template) ? template[0] ?? '' : '';
}
export function hidden(key: string, visitor: boolean) {
  const field = key.toLowerCase().replace(/_/g, '');
  return (
    [
      'id',
      'userid',
      'profileid',
      'token',
      'password',
      'profilepicture',
    ].includes(field) ||
    (visitor && field === 'username')
  );
}

export function writableFields(tab: string, data: Fields): Fields {
  if (tab === 'overview')
    return {
      aboutUser: data.aboutUser ?? '',
      testimonials: data.testimonials ?? '',
    };
  return Object.fromEntries(
    Object.entries(data).filter(
      ([key]) => !hidden(key, true) && !['role', 'fullName'].includes(key),
    ),
  );
}

export function validateFields(data: Fields): string | undefined {
  function walk(
    value: unknown,
    key: string,
    parent: string,
  ): string | undefined {
    if (Array.isArray(value)) {
      if (value.length > 100)
        return caption(key) + ' supports up to 100 entries.';
      for (const row of value) {
        if (
          (key === 'socialLink' || key === 'researcherIds') &&
          isRecord(row) &&
          (!String(row.type || '').trim() || !String(row.value || '').trim())
        )
          return 'Complete or remove the ' + caption(key).toLowerCase() + '.';
        const problem = walk(row, key, key);
        if (problem) return problem;
      }
      return;
    }
    if (isRecord(value)) {
      for (const [name, child] of Object.entries(value)) {
        const problem = walk(child, name, key);
        if (problem) return problem;
      }
      return;
    }
    if (typeof value !== 'string' || !value.trim()) return;
    const input = value.trim();
    const label = caption(key);
    if (value.length > 10000) return label + ' exceeds 10,000 characters.';
    if (
      /email$/i.test(key) &&
      (input.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input))
    )
      return 'Enter a valid email address.';
    if (key === 'countryCode' && !/^\+\d{1,4}$/.test(input))
      return 'Enter a country code such as +91.';
    if (
      /(phone|mobile)$/i.test(key) &&
      (!/^[+\d ().-]+$/.test(input) ||
        !/^\d{7,15}$/.test(input.replace(/\D/g, '')))
    )
      return label + ' needs 7 to 15 digits.';
    if (
      /year$/i.test(key) &&
      (!/^\d{4}$/.test(input) ||
        Number(input) < 1800 ||
        Number(input) > new Date().getFullYear() + 10)
    )
      return 'Enter a valid four-digit year for ' + label + '.';
    if (/date$/i.test(key)) {
      const date = new Date(input + 'T00:00:00Z');
      if (
        !/^\d{4}-\d{2}-\d{2}$/.test(input) ||
        Number.isNaN(date.getTime()) ||
        date.toISOString().slice(0, 10) !== input
      )
        return label + ' must be a real date in YYYY-MM-DD format.';
    }
    if (
      /(web|website|url)$/i.test(key) ||
      (key === 'value' && parent === 'socialLink')
    ) {
      if (
        !/^(https?:\/\/)?[^\s.:/]+(?:\.[^\s.:/]+)*\.[a-z]{2,}(?::\d+)?(?:[/?#][^\s]*)?$/i.test(
          input,
        )
      )
        return 'Enter a valid website link.';
    }
  }
  return walk(data, '', '');
}
